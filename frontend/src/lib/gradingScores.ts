import { ApiClientError } from './authenticatedApiClient'
import type { SavedCriterion } from './examBuilder'
import type { IntervalPayload } from './graderIntervals'

/** Task 12.3: score decisions, the POST /SubmitScore body, and the saved scores read back by /SubmissionWorkspace. */
export type ScoreDecision = 'accepted' | 'overridden' | 'annotated'
export type ScoreAction = 'accept' | 'override' | 'annotate'

/** The caller's own saved score for one criterion (never another grader's: task 20.2 keeps double grading blind). */
export interface SavedScore {
  readonly criterionId: string
  readonly points: string
  readonly decision: ScoreDecision
  readonly comment: string | null
  readonly aiSuggestionId: string | null
  readonly updatedAt: string
}
/** The newest supported AI suggestion for one criterion (tasks 13.1–13.3 create them). */
export interface AiSuggestion {
  readonly suggestionId: string
  readonly criterionId: string
  readonly suggestedPoints: string
  readonly rationale: string | null
  /** Transcript segments the 13.3 checker accepted; empty from a backend that does not send them yet. */
  readonly segmentIds: readonly string[]
}
/** The POST /SubmitScore body (docs/api/submit-score-contract.md). The grader comes from the token. */
export interface ScoreRequest {
  readonly submission_id: string
  readonly criterion_id: string
  readonly points: string
  readonly decision: ScoreDecision
  readonly comment: string | null
  readonly ai_suggestion_id: string | null
  readonly time_spent_ms?: number
  /** Task 12.2: the grader's whole set of marked intervals; left out keeps the saved ones. */
  readonly intervals?: readonly IntervalPayload[]
}

export const MAX_COMMENT_LENGTH = 4000
/** Keys that work anywhere in the grading workspace except while typing (task 12.3). */
export const SCORE_SHORTCUTS = Object.freeze([
  ['A', 'Save suggested score'], ['O', 'Focus points'], ['C', 'Focus comment'], ['J', 'Next criterion'], ['K', 'Previous criterion'],
] as const)
const ID = /^[1-9][0-9]{0,18}$/
const POINTS = /^[0-9]{1,3}\.[0-9]{2}$/
const DECISIONS: readonly string[] = ['accepted', 'overridden', 'annotated']

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function cents(points: string): number { return Math.round(Number(points) * 100) }

/** Reads points typed by a grader: 0 to max, at most 2 decimals. Returns "8.50" style text or null. */
export function normalizePoints(text: string, maxPoints: string): string | null {
  const value = text.trim()
  if (!/^(?:\d{1,3}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null
  const amount = Math.round(Number(value) * 100)
  if (!Number.isFinite(amount) || amount < 0 || amount > cents(maxPoints)) return null
  return (amount / 100).toFixed(2)
}

/** "8.50" → "8.5", "10.00" → "10", matching the rubric panel. */
export function displayPoints(points: string): string { return points.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1') }

export interface ScoreDraft { readonly points: string; readonly comment: string }

export function draftFromScore(score?: SavedScore): ScoreDraft {
  return { points: score ? displayPoints(score.points) : '', comment: score?.comment ?? '' }
}

export function hasScoreEdits(draft: ScoreDraft | undefined, score: SavedScore | undefined, maximum: string): boolean {
  if (!draft) return false
  const pointsChanged = score ? normalizePoints(draft.points, maximum) !== score.points : draft.points !== ''
  return pointsChanged || draft.comment.trim() !== (score?.comment ?? '').trim()
}

export function draftAfterScoreSave(action: ScoreAction, draft: ScoreDraft, previous: SavedScore | undefined, stored: SavedScore): ScoreDraft {
  const confirmed = draftFromScore(stored)
  // A comment-only save keeps the stored points. Keep a different, unsaved points entry in the form.
  return action === 'annotate' && draft.points !== draftFromScore(previous).points ? { ...confirmed, points: draft.points } : confirmed
}

export function decisionLabel(decision: ScoreDecision): string {
  return decision === 'accepted' ? 'AI score accepted' : decision === 'overridden' ? 'Manually scored' : 'Comment saved'
}

export type ScoreBuild = { readonly ok: true; readonly body: ScoreRequest } | { readonly ok: false; readonly error: string }

/**
 * Builds the request for one action:
 * - accept: keep the AI suggestion's points (only when a supported suggestion exists);
 * - override: the grader's own points, recording the suggestion they started from;
 * - annotate: keep the current score (saved, else the suggestion) and add a comment.
 */
export function buildScoreRequest(action: ScoreAction, input: {
  submissionId: string
  criterion: SavedCriterion
  suggestion: AiSuggestion | null
  saved: SavedScore | null
  pointsText: string
  comment: string
  timeSpentMs?: number
}): ScoreBuild {
  const { submissionId, criterion, suggestion, saved } = input
  const comment = input.comment.trim() ? input.comment.trim() : null
  if (comment && comment.length > MAX_COMMENT_LENGTH) return { ok: false, error: `Keep the comment under ${MAX_COMMENT_LENGTH} characters.` }
  const time = input.timeSpentMs !== undefined && Number.isInteger(input.timeSpentMs) && input.timeSpentMs >= 0
    ? { time_spent_ms: Math.min(input.timeSpentMs, 2147483647) } : {}
  const base = { submission_id: submissionId, criterion_id: criterion.criterion_id, comment, ...time }
  if (action === 'accept') {
    if (!suggestion) return { ok: false, error: 'There is no AI suggestion for this criterion. Enter your points and choose Save score.' }
    return { ok: true, body: { ...base, points: suggestion.suggestedPoints, decision: 'accepted', ai_suggestion_id: suggestion.suggestionId } }
  }
  if (action === 'override') {
    const points = normalizePoints(input.pointsText, criterion.max_points)
    if (points === null) return { ok: false, error: `Enter a score from 0 to ${displayPoints(criterion.max_points)}, with at most 2 decimals.` }
    return { ok: true, body: { ...base, points, decision: 'overridden', ai_suggestion_id: suggestion?.suggestionId ?? null } }
  }
  if (!comment) return { ok: false, error: 'Write a comment before saving it with the score.' }
  if (saved) return { ok: true, body: { ...base, points: saved.points, decision: 'annotated', ai_suggestion_id: saved.aiSuggestionId } }
  if (suggestion) return { ok: true, body: { ...base, points: suggestion.suggestedPoints, decision: 'annotated', ai_suggestion_id: suggestion.suggestionId } }
  return { ok: false, error: 'Enter your points and choose Save score to save this comment with your first score.' }
}

function savedScore(value: unknown, invalid: () => never): SavedScore {
  if (!record(value) || typeof value.criterion_id !== 'string' || !ID.test(value.criterion_id) ||
      typeof value.points !== 'string' || !POINTS.test(value.points) ||
      typeof value.decision !== 'string' || !DECISIONS.includes(value.decision) ||
      (value.comment !== null && typeof value.comment !== 'string') ||
      (value.ai_suggestion_id !== null && (typeof value.ai_suggestion_id !== 'string' || !ID.test(value.ai_suggestion_id))) ||
      typeof value.updated_at !== 'string') return invalid()
  return { criterionId: value.criterion_id, points: value.points, decision: value.decision as ScoreDecision,
    comment: value.comment, aiSuggestionId: value.ai_suggestion_id, updatedAt: value.updated_at }
}

/**
 * The task 12.3 additions to the /SubmissionWorkspace reply. A backend without them (before deployment)
 * gives empty lists; present but malformed values are rejected.
 */
export function parseWorkspaceScores(value: Record<string, unknown>, rubric: readonly SavedCriterion[], invalid: () => never):
  { myScores: readonly SavedScore[]; aiSuggestions: readonly AiSuggestion[] } {
  const maximum = new Map(rubric.map((criterion) => [criterion.criterion_id, cents(criterion.max_points)]))
  const fits = (criterionId: string, points: string) => maximum.has(criterionId) && cents(points) <= (maximum.get(criterionId) ?? -1)
  const scores = value.my_scores ?? []
  const offered = value.ai_suggestions ?? []
  if (!Array.isArray(scores) || !Array.isArray(offered) || scores.length > rubric.length || offered.length > rubric.length) return invalid()
  const myScores = scores.map((item) => savedScore(item, invalid))
  const aiSuggestions = offered.map((item): AiSuggestion => {
    if (!record(item) || typeof item.suggestion_id !== 'string' || !ID.test(item.suggestion_id) ||
        typeof item.criterion_id !== 'string' || typeof item.suggested_points !== 'string' || !POINTS.test(item.suggested_points) ||
        (item.rationale !== null && typeof item.rationale !== 'string')) return invalid()
    const segmentIds = item.segment_ids ?? []
    if (!Array.isArray(segmentIds) || !segmentIds.every((id) => typeof id === 'string' && ID.test(id))) return invalid()
    return { suggestionId: item.suggestion_id, criterionId: item.criterion_id, suggestedPoints: item.suggested_points, rationale: item.rationale, segmentIds }
  })
  const unique = (ids: string[]) => new Set(ids).size === ids.length
  if (!myScores.every((score) => fits(score.criterionId, score.points)) || !unique(myScores.map((score) => score.criterionId)) ||
      !aiSuggestions.every((item) => fits(item.criterionId, item.suggestedPoints)) || !unique(aiSuggestions.map((item) => item.criterionId))) return invalid()
  return { myScores, aiSuggestions }
}

/** Checks the /SubmitScore reply against what was sent before showing it as saved. */
export function parseScoreResponse(value: unknown, request: ScoreRequest): SavedScore {
  const invalid = (): never => { throw new ApiClientError(503, 'The save result is unknown. Reload the workspace to check whether the score was saved.') }
  if (!record(value) || value.submission_id !== request.submission_id) return invalid()
  const score = savedScore(value, invalid)
  if (score.criterionId !== request.criterion_id || score.points !== request.points || score.decision !== request.decision ||
      score.comment !== request.comment || score.aiSuggestionId !== request.ai_suggestion_id) return invalid()
  return score
}

/** What a save did: saved, refused before sending, refused by the server, or unknown (it may have been saved). */
export type SaveOutcome = 'saved' | 'invalid' | 'rejected' | 'unknown' | 'skipped'

/** 4xx answers are definite refusals; anything else may have reached the database. */
export function scoreFailure(error: unknown): SaveOutcome {
  return error instanceof ApiClientError && error.status >= 400 && error.status < 500 ? 'rejected' : 'unknown'
}

export function scoreErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again, then save the score.'
  if (status === 403) return 'You may not score this submission. Ask the instructor to check your assignment.'
  if (status === 404) return 'This submission no longer exists. Return to the submissions list.'
  if (status === 409) return 'Not saved: this exam’s grades are approved, or another grader is grading this submission.'
  if (status === 422) return 'Not saved: the server rejected this score. Reload the workspace and check the rubric.'
  if (error instanceof ApiClientError && error.message) return error.message
  return 'We could not confirm this save. Reopen the submission to check your saved score before trying again.'
}

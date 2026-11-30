import { describe, expect, it } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import type { SavedCriterion } from './examBuilder'
import type { AiSuggestion, SavedScore } from './gradingScores'
import { buildScoreRequest, displayPoints, draftAfterScoreSave, draftFromScore, hasScoreEdits,
  normalizePoints, parseScoreResponse, parseWorkspaceScores, scoreErrorMessage, scoreFailure } from './gradingScores'

const criterion: SavedCriterion = { criterion_id: '7', position: 1, name: 'Explains stacks', description: null, max_points: '10.00',
  levels: [{ level_id: '71', label: 'Complete', points: '10.00', description: null }] }
const suggestion: AiSuggestion = { suggestionId: '301', criterionId: '7', suggestedPoints: '8.00', rationale: 'Says LIFO.', segmentIds: [] }
const saved: SavedScore = { criterionId: '7', points: '6.50', decision: 'overridden', comment: null, aiSuggestionId: '301', updatedAt: '2026-11-13T15:00:00Z' }
const input = { submissionId: '42', criterion, suggestion: null, saved: null, pointsText: '', comment: '' }
const invalid = (): never => { throw new ApiClientError(503, 'bad') }

describe('score drafts and confirmed progress', () => {
  it('distinguishes zero from an empty field and accepts equivalent saved decimal values', () => {
    expect(hasScoreEdits(draftFromScore(), undefined, '10.00')).toBe(false)
    expect(hasScoreEdits({ points: '0', comment: '' }, undefined, '10.00')).toBe(true)
    expect(hasScoreEdits({ points: '6.50', comment: '  ' }, saved, '10.00')).toBe(false)
    expect(hasScoreEdits({ points: '', comment: '' }, saved, '10.00')).toBe(true)
  })
  it('preserves separately edited points when only the comment is saved', () => {
    const draft = { points: '8', comment: '  Added context  ' }
    const confirmed = { ...saved, comment: 'Added context' }
    expect(draftAfterScoreSave('annotate', draft, saved, confirmed)).toEqual({ points: '8', comment: 'Added context' })
    expect(draftAfterScoreSave('annotate', { ...draft, points: '' }, undefined, confirmed)).toEqual({ points: '6.5', comment: 'Added context' })
    expect(draftAfterScoreSave('accept', draft, saved, confirmed)).toEqual(draftFromScore(confirmed))
    expect(draftAfterScoreSave('override', draft, saved, confirmed)).toEqual(draftFromScore(confirmed))
  })
})

describe('score requests (task 12.3)', () => {
  it('accepts the AI suggestion with its points and id', () => {
    expect(buildScoreRequest('accept', { ...input, suggestion, comment: '  good  ', timeSpentMs: 4100 })).toEqual({ ok: true, body: {
      submission_id: '42', criterion_id: '7', points: '8.00', decision: 'accepted', comment: 'good', ai_suggestion_id: '301', time_spent_ms: 4100 } })
  })
  it('refuses Accept when there is no suggestion', () => {
    expect(buildScoreRequest('accept', input)).toMatchObject({ ok: false, error: expect.stringContaining('no AI suggestion') })
  })
  it('overrides with typed points and records the suggestion it started from', () => {
    expect(buildScoreRequest('override', { ...input, suggestion, pointsText: '6.5' })).toMatchObject({ ok: true,
      body: { points: '6.50', decision: 'overridden', ai_suggestion_id: '301', comment: null } })
    expect(buildScoreRequest('override', { ...input, pointsText: '0' })).toMatchObject({ ok: true, body: { points: '0.00', ai_suggestion_id: null } })
  })
  it.each(['', '11', '-1', '1.234', 'abc', '1e1'])('refuses override points %j', (pointsText) => {
    expect(buildScoreRequest('override', { ...input, pointsText })).toMatchObject({ ok: false, error: expect.stringContaining('from 0 to 10') })
  })
  it('annotates the saved score, else the suggestion, and needs a comment', () => {
    expect(buildScoreRequest('annotate', { ...input, saved, suggestion, comment: 'Missed the base case.' })).toMatchObject({ ok: true,
      body: { points: '6.50', decision: 'annotated', ai_suggestion_id: '301', comment: 'Missed the base case.' } })
    expect(buildScoreRequest('annotate', { ...input, suggestion, comment: 'Fine.' })).toMatchObject({ ok: true, body: { points: '8.00', ai_suggestion_id: '301' } })
    expect(buildScoreRequest('annotate', { ...input, saved, comment: '   ' })).toMatchObject({ ok: false, error: expect.stringContaining('Write a comment') })
    expect(buildScoreRequest('annotate', { ...input, comment: 'x' })).toMatchObject({ ok: false, error: expect.stringContaining('choose Save score') })
  })
  it('normalizes and displays points', () => {
    expect(normalizePoints(' 7.5 ', '10.00')).toBe('7.50'); expect(normalizePoints('.5', '10.00')).toBe('0.50')
    expect(normalizePoints('10.01', '10.00')).toBeNull()
    expect(displayPoints('8.50')).toBe('8.5'); expect(displayPoints('10.00')).toBe('10'); expect(displayPoints('0.25')).toBe('0.25')
  })
})

describe('saved scores and suggestions in the workspace reply', () => {
  const row = { criterion_id: '7', points: '6.50', decision: 'overridden', comment: null, ai_suggestion_id: null, updated_at: '2026-11-13T15:00:00Z' }
  const offered = { suggestion_id: '301', criterion_id: '7', suggested_points: '8.00', rationale: null }
  it('gives empty lists when the backend has not added them yet', () => {
    expect(parseWorkspaceScores({}, [criterion], invalid)).toEqual({ myScores: [], aiSuggestions: [] })
  })
  it('reads the caller’s scores and suggestions', () => {
    expect(parseWorkspaceScores({ my_scores: [row], ai_suggestions: [offered] }, [criterion], invalid)).toEqual({
      myScores: [{ criterionId: '7', points: '6.50', decision: 'overridden', comment: null, aiSuggestionId: null, updatedAt: '2026-11-13T15:00:00Z' }],
      aiSuggestions: [{ suggestionId: '301', criterionId: '7', suggestedPoints: '8.00', rationale: null, segmentIds: [] }] })
  })
  it('reads the cited segment IDs of a suggestion', () => {
    expect(parseWorkspaceScores({ ai_suggestions: [{ ...offered, segment_ids: ['501', '502'] }] }, [criterion], invalid).aiSuggestions[0].segmentIds)
      .toEqual(['501', '502'])
  })
  it.each([
    { my_scores: [{ ...row, criterion_id: '8' }] }, { my_scores: [{ ...row, points: '10.50' }] }, { my_scores: [row, row] },
    { my_scores: [{ ...row, decision: 'approved' }] }, { my_scores: 'x' }, { ai_suggestions: [{ ...offered, suggested_points: '11.00' }] },
    { ai_suggestions: [{ ...offered, suggestion_id: '0' }] }, { ai_suggestions: [{ ...offered, segment_ids: ['x'] }] },
    { ai_suggestions: [{ ...offered, segment_ids: '501' }] },
  ])('rejects malformed values %#', (value) => {
    expect(() => parseWorkspaceScores(value, [criterion], invalid)).toThrow(ApiClientError)
  })
  it('checks the save reply against the request', () => {
    const request = { submission_id: '42', criterion_id: '7', points: '6.50', decision: 'overridden' as const, comment: null, ai_suggestion_id: null }
    expect(parseScoreResponse({ ...row, submission_id: '42', score_id: '900' }, request)).toMatchObject({ points: '6.50' })
    expect(() => parseScoreResponse({ ...row, submission_id: '42', points: '6.00' }, request)).toThrow(/unknown/)
    expect(() => parseScoreResponse({ ...row, submission_id: '43' }, request)).toThrow(ApiClientError)
  })
  it('tells definite refusals from unknown results', () => {
    expect(scoreFailure(new ApiClientError(409, ''))).toBe('rejected'); expect(scoreFailure(new ApiClientError(422, ''))).toBe('rejected')
    expect(scoreFailure(new ApiClientError(503, ''))).toBe('unknown'); expect(scoreFailure(new TypeError('network'))).toBe('unknown')
  })
  it('explains save errors', () => {
    expect(scoreErrorMessage(new ApiClientError(409, ''))).toContain('approved, or another grader')
    expect(scoreErrorMessage(new ApiClientError(403, ''))).toContain('may not score')
    expect(scoreErrorMessage(new Error('x'))).toContain('Reopen the submission to check your saved score')
  })
})

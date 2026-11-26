import { isSubmissionId } from './submissionPlaybackApi'
import { normalizeTranscriptTimeline } from './transcriptTimeline'

/**
 * Normalized frontend integration boundary, not an existing HTTP response DTO.
 * A future backend adapter must explicitly map the citation checker's verdict;
 * a supported suggestion by itself does not authorize evidence navigation.
 */
export interface EvidenceCitation {
  readonly segmentId: string
  readonly validation: 'accepted' | 'rejected' | 'pending'
}

export interface CriterionEvidence {
  readonly criterionId: string
  readonly suggestionStatus: 'supported' | 'unsupported' | 'failed' | 'pending'
  readonly citations: readonly EvidenceCitation[]
}

export interface SubmissionCriterionEvidence {
  readonly submissionId: string
  readonly criteria: readonly CriterionEvidence[]
}

export interface CriterionEvidenceApi {
  readonly kind: 'backend' | 'development-fixture'
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionCriterionEvidence>
}

export interface CriterionEvidenceResolution {
  readonly status: 'cited' | 'none' | 'unavailable' | 'unsupported' | 'pending' | 'failed' | 'invalid'
  readonly segmentIds: readonly string[]
  readonly firstSegmentId: string | null
  readonly firstStartSeconds: number | null
  /** Unusable unique IDs plus malformed entries; accepted duplicates are deduplicated. */
  readonly ignoredCount: number
}

const MAX_CRITERIA = 1000
const MAX_CITATIONS = 10_000
const MAX_SEGMENTS = 100_000
const EMPTY_IDS: readonly string[] = Object.freeze([])
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function empty(status: Exclude<CriterionEvidenceResolution['status'], 'cited'>, ignoredCount = 0): CriterionEvidenceResolution {
  return Object.freeze({ status, segmentIds: EMPTY_IDS, firstSegmentId: null, firstStartSeconds: null, ignoredCount })
}

/**
 * Resolve IDs only within this submission's already-decoded transcript.
 * Never repair timestamps, infer evidence from words, or use array position as
 * a citation identity. The workspace supplies a submission-scoped transcript.
 * Re-running this pure projection updates highlights without moving a player.
 */
export function resolveCriterionEvidence(snapshot: unknown, submissionId: string, criterionId: string | null,
  transcriptSegments: unknown): CriterionEvidenceResolution {
  if (!isSubmissionId(submissionId)) return empty('invalid')
  if (criterionId === null || snapshot === null || snapshot === undefined) return empty('unavailable')
  if (!isSubmissionId(criterionId) || !record(snapshot) || snapshot.submissionId !== submissionId ||
      !Array.isArray(snapshot.criteria) || snapshot.criteria.length > MAX_CRITERIA) return empty('invalid')

  const matches = snapshot.criteria.filter((entry: unknown) => record(entry) && entry.criterionId === criterionId)
  if (matches.length === 0) return empty('unavailable')
  if (matches.length !== 1) return empty('invalid')
  const criterion = matches[0] as Record<string, unknown>
  if (!Array.isArray(criterion.citations) || criterion.citations.length > MAX_CITATIONS) return empty('invalid')
  if (criterion.suggestionStatus === 'unsupported' || criterion.suggestionStatus === 'failed' || criterion.suggestionStatus === 'pending') {
    return empty(criterion.suggestionStatus)
  }
  if (criterion.suggestionStatus !== 'supported') return empty('invalid')
  if (!Array.isArray(transcriptSegments) || transcriptSegments.length > MAX_SEGMENTS) return empty('unavailable')

  let ignoredCount = 0
  const references = new Map<string, { accepted: boolean; blocked: boolean }>()
  for (const citation of criterion.citations) {
    if (!record(citation) || !isSubmissionId(citation.segmentId)) {
      ignoredCount += 1
      continue
    }
    const reference = references.get(citation.segmentId) ?? { accepted: false, blocked: false }
    // Any conflicting rejected, pending, or unknown verdict wins over an
    // accepted duplicate. Array order must never restore rejected evidence.
    if (citation.validation === 'accepted') reference.accepted = true
    else reference.blocked = true
    references.set(citation.segmentId, reference)
  }

  const timeline = normalizeTranscriptTimeline(transcriptSegments)
  const byId = new Set(timeline.map((segment) => segment.segmentId))
  const valid = new Set<string>()
  for (const [id, reference] of references) {
    if (reference.accepted && !reference.blocked && byId.has(id)) valid.add(id)
    else ignoredCount += 1
  }
  const cited = timeline.filter((segment) => valid.has(segment.segmentId))
  if (cited.length === 0) return empty('none', ignoredCount)
  return Object.freeze({ status: 'cited', segmentIds: Object.freeze(cited.map((segment) => segment.segmentId)),
    firstSegmentId: cited[0].segmentId, firstStartSeconds: cited[0].startSeconds, ignoredCount })
}

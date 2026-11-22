import type { TranscriptSpeaker } from './submissionTranscriptApi'

export interface TranscriptTimelineSegment {
  readonly segmentId: string
  readonly segmentNo: number
  readonly startSeconds: number
  readonly endSeconds: number
  readonly speaker: TranscriptSpeaker
  readonly originalSpeaker?: TranscriptSpeaker
  readonly text: string
}

const MAX_MILLISECONDS = 2_147_483_647
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
function identity(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
}
function earlier(left: TranscriptTimelineSegment, right: TranscriptTimelineSegment): number {
  return left.segmentNo - right.segmentNo || (left.segmentId < right.segmentId ? -1 : left.segmentId > right.segmentId ? 1 : 0)
}

/**
 * Rendering boundary for the already-decoded millisecond API DTO. Keep stable
 * backend IDs and mapped roles; do not infer speakers or repair invalid times.
 * All copies of an ambiguous duplicate ID are omitted, including malformed
 * copies, so a citation or seek cannot silently choose another target.
 */
export function normalizeTranscriptTimeline(input: unknown): readonly TranscriptTimelineSegment[] {
  if (!Array.isArray(input)) return Object.freeze([])
  const counts = new Map<string, number>()
  for (const row of input) {
    if (object(row) && identity(row.segmentId)) counts.set(row.segmentId, (counts.get(row.segmentId) ?? 0) + 1)
  }
  const segments: TranscriptTimelineSegment[] = []
  for (const row of input) {
    if (!object(row) || !identity(row.segmentId) || counts.get(row.segmentId) !== 1 ||
        !Number.isSafeInteger(row.segmentNo) || Number(row.segmentNo) < 1 ||
        !Number.isSafeInteger(row.startMs) || Number(row.startMs) < 0 ||
        !Number.isSafeInteger(row.endMs) || Number(row.endMs) <= Number(row.startMs) || Number(row.endMs) > MAX_MILLISECONDS ||
        typeof row.speaker !== 'string' || !['examiner', 'student', 'unknown'].includes(row.speaker) ||
        typeof row.text !== 'string' || !row.text.trim()) continue
    segments.push(Object.freeze({ segmentId: row.segmentId, segmentNo: Number(row.segmentNo),
      startSeconds: Number(row.startMs) / 1000, endSeconds: Number(row.endMs) / 1000,
      speaker: row.speaker as TranscriptSpeaker, text: row.text,
      ...(row.originalSpeaker === 'student' || row.originalSpeaker === 'examiner' || row.originalSpeaker === 'unknown'
        ? { originalSpeaker: row.originalSpeaker } : {}) }))
  }
  segments.sort((left, right) => left.startSeconds - right.startSeconds || earlier(left, right))
  return Object.freeze(segments)
}

/** Half-open intervals: a boundary belongs to the next segment, never the ended one. */
export function activeTranscriptSegment(segments: readonly TranscriptTimelineSegment[], currentTime: unknown): TranscriptTimelineSegment | null {
  if (typeof currentTime !== 'number' || !Number.isFinite(currentTime) || currentTime < 0) return null
  let active: TranscriptTimelineSegment | null = null
  for (const segment of segments) {
    if (segment.startSeconds <= currentTime && currentTime < segment.endSeconds &&
        (!active || segment.startSeconds > active.startSeconds ||
          (segment.startSeconds === active.startSeconds && earlier(segment, active) < 0))) active = segment
  }
  return active
}

/** Desired scrollTop within the transcript only; null means the row is already visible. */
export function transcriptFollowScrollTop({ scrollTop, viewportHeight, rowTop, rowHeight, inset = 8 }: {
  scrollTop: number
  viewportHeight: number
  rowTop: number
  rowHeight: number
  inset?: number
}): number | null {
  if (![scrollTop, viewportHeight, rowTop, rowHeight, inset].every(Number.isFinite) ||
      scrollTop < 0 || viewportHeight <= 0 || rowTop < 0 || rowHeight <= 0 || inset < 0) return null
  const padding = Math.min(inset, viewportHeight / 4)
  const top = scrollTop + padding, bottom = scrollTop + viewportHeight - padding
  if (rowTop < top || rowHeight > viewportHeight - padding * 2) return Math.max(0, rowTop - padding)
  if (rowTop + rowHeight > bottom) return Math.max(0, rowTop + rowHeight - viewportHeight + padding)
  return null
}

/** A deliberate criterion activation, distinct from refreshed citation data. */
export interface EvidenceScrollRequest {
  readonly submissionId: string
  readonly segmentId: string
  readonly activation: number
}

/** Resolve only an explicitly cited target in this panel's current timeline. */
export function evidenceScrollSegmentId(request: EvidenceScrollRequest | null | undefined,
  submissionId: string, citedIds: ReadonlySet<string>, timelineIds: ReadonlySet<string>): string | null {
  if (!request || request.submissionId !== submissionId || typeof request.segmentId !== 'string' ||
      !Number.isSafeInteger(request.activation) || request.activation < 1 ||
      !citedIds.has(request.segmentId) || !timelineIds.has(request.segmentId)) return null
  return request.segmentId
}

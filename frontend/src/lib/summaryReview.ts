import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedUploadClient } from './authenticatedApiClient'
import { isSubmissionId } from './submissionPlaybackApi'

export type SummaryDecision = 'Accepted' | 'Accepted with edits' | 'Discarded'
export interface SummaryReview {
  submissionId: string
  savedComment: string | null
  locked: boolean
  decision: SummaryDecision | null
  draft: { id: string; text: string } | null
}
export interface SummaryApi {
  read(id: string, signal?: AbortSignal): Promise<SummaryReview>
  decide(current: SummaryReview, action: 'accept' | 'discard', text: string): Promise<SummaryReview>
}
const invalid = (): never => { throw new Error('The summary response could not be verified.') }
export function parseSummary(data: unknown, id: string): SummaryReview {
  if (!data || typeof data !== 'object') return invalid()
  const r = data as Record<string, unknown>
  if (!isSubmissionId(id) || r.submission_id !== id || typeof r.locked !== 'boolean' ||
      (r.saved_comment !== null && typeof r.saved_comment !== 'string') ||
      (r.decision !== null && !['Accepted','Accepted with edits','Discarded'].includes(String(r.decision)))) return invalid()
  let draft = null
  if (r.draft !== null) {
    const d = r.draft as Record<string, unknown> | undefined
    if (!d || !isSubmissionId(d.id) || typeof d.text !== 'string' || !d.text.trim() || r.locked || r.decision !== null) return invalid()
    draft = { id:d.id, text:d.text }
  }
  return { submissionId:id, savedComment:r.saved_comment, locked:r.locked, decision:r.decision as SummaryDecision | null, draft }
}
export function summaryApi(client: Pick<AuthenticatedUploadClient,'get'|'post200'>): SummaryApi {
  return {
    async read(id,signal) { return parseSummary(await client.get('/SummaryReview',signal,{submission_id:id}),id) },
    async decide(current,action,text) {
      if (current.locked || !current.draft) throw new ApiClientError(409,'Draft unavailable.')
      const id = current.submissionId
      const reply = parseSummary(await client.post200('/SummaryReview',{submission_id:id,draft_id:current.draft.id,
        action, text:action === 'accept' ? text : null, expected_comment:current.savedComment}),id)
      const expected = action === 'discard' ? 'Discarded' : text === current.draft.text ? 'Accepted' : 'Accepted with edits'
      if (reply.draft || reply.decision !== expected || (action === 'accept' && reply.savedComment !== text)) return invalid()
      return reply
    },
  }
}

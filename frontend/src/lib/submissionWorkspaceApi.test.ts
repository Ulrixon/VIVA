import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createSubmissionWorkspaceApi, createWorkspaceEvidenceApi, parseSubmissionWorkspace, workspaceErrorMessage } from './submissionWorkspaceApi'

function response() {
  return { submission_id: '21', exam_id: '501', exam_title: 'Oral assessment', status: 'ready_for_grading', error_message: null,
    rubric: { total_points: '4.00', criteria: [{ criterion_id: '11', position: 1, name: 'Reasoning', description: 'Explain the reasoning.', max_points: '4.00',
      levels: [{ level_id: '31', label: 'Complete', points: '4.00', description: 'All steps are justified.' }] }] } }
}

describe('grader-only rubric workspace read contract', () => {
  it('reuses stored rubric IDs, definitions and levels without duplicating transcript state', () => {
    const parsed = parseSubmissionWorkspace(response(), '21')
    expect(parsed.rubric[0]).toMatchObject({ criterion_id: '11', description: 'Explain the reasoning.', levels: [{ level_id: '31' }] })
    expect(parsed).not.toHaveProperty('transcript')
  })
  it('accepts a real empty rubric instead of substituting sample criteria', () => {
    const value = response(); value.rubric.criteria = []; value.rubric.total_points = '0.00'
    expect(parseSubmissionWorkspace(value, '21')).toMatchObject({ rubric: [], totalPoints: '0.00' })
  })
  it('drops extra private response fields instead of keeping a second transcript, score, or signed link', () => {
    const value = { ...response(), transcript: { private: 'PRIVATE' }, scores: ['PRIVATE'], video_url: 'PRIVATE' }
    expect(JSON.stringify(parseSubmissionWorkspace(value, '21'))).not.toContain('PRIVATE')
  })
  it.each([
    (value: ReturnType<typeof response>) => { value.submission_id = '22' },
    (value: ReturnType<typeof response>) => { value.exam_id = '0' },
    (value: ReturnType<typeof response>) => { value.exam_title = '' },
    (value: ReturnType<typeof response>) => { value.status = 'invented' },
    (value: ReturnType<typeof response>) => { value.rubric.criteria[0].criterion_id = '0' },
    (value: ReturnType<typeof response>) => { value.rubric.criteria[0].position = 2 },
    (value: ReturnType<typeof response>) => { value.rubric.criteria[0].levels[0].points = 'NaN' },
    (value: ReturnType<typeof response>) => { value.rubric.total_points = 'NaN' },
  ])('rejects mixed submissions and malformed stored rubric data', (change) => {
    const value = response(); change(value)
    expect(() => parseSubmissionWorkspace(value, '21')).toThrow(ApiClientError)
  })
  it('loads the supplemental rubric endpoint independently from transcript and media requests', async () => {
    const get = vi.fn().mockResolvedValue(response()), abort = new AbortController()
    const api = createSubmissionWorkspaceApi({ get })
    await expect(api.load('21', abort.signal)).resolves.toMatchObject({ submissionId: '21', examId: '501' })
    expect(get).toHaveBeenCalledExactlyOnceWith('/SubmissionWorkspace', abort.signal, { submission_id: '21' })
  })
  it('does not fall back to synthetic data when access is denied', async () => {
    const denied = new ApiClientError(403, 'private backend error')
    await expect(createSubmissionWorkspaceApi({ get: vi.fn().mockRejectedValue(denied) }).load('21')).rejects.toBe(denied)
    expect(workspaceErrorMessage(denied)).toContain('permission to grade')
    expect(workspaceErrorMessage(denied)).not.toContain('private')
  })
  it('does not send invalid IDs or an already cancelled request', async () => {
    const get = vi.fn(), api = createSubmissionWorkspaceApi({ get }), abort = new AbortController()
    await expect(api.load('../21')).rejects.toMatchObject({ status: 400 })
    abort.abort(); await expect(api.load('21', abort.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
  })
  it('posts a score to /SubmitScore with 200 and checks the reply (task 12.3)', async () => {
    const request = { submission_id: '21', criterion_id: '11', points: '3.00', decision: 'overridden' as const, comment: null, ai_suggestion_id: null }
    const post200 = vi.fn().mockResolvedValue({ score_id: '9', submission_id: '21', criterion_id: '11', grader_id: 'g', is_main_grader: true,
      points: '3.00', decision: 'overridden', comment: null, ai_suggestion_id: null, created_at: 'x', updated_at: '2026-11-13T15:00:00Z' })
    const api = createSubmissionWorkspaceApi({ get: vi.fn(), post200 })
    await expect(api.submitScore!(request)).resolves.toMatchObject({ criterionId: '11', points: '3.00' })
    expect(post200).toHaveBeenCalledWith('/SubmitScore', request, undefined)
    expect(createSubmissionWorkspaceApi({ get: vi.fn() }).submitScore).toBeUndefined()
  })
  const job = (fields = {}) => ({ job_id: '12', submission_id: '21', state: 'queued', reason: null,
    requested_at: '2026-11-21T15:00:00Z', finished_at: null, ...fields })
  it('starts preliminary grading with POST /StartPreliminaryGrading (task 13.2)', async () => {
    const post200 = vi.fn().mockResolvedValue({ job: job(), started: false })
    const api = createSubmissionWorkspaceApi({ get: vi.fn(), post200 })
    await expect(api.startGrading!('21')).resolves.toEqual({ jobId: '12', state: 'queued', reason: null, requestedAt: '2026-11-21T15:00:00Z' })
    expect(post200).toHaveBeenCalledWith('/StartPreliminaryGrading', { submission_id: '21' }, undefined)
    await expect(api.startGrading!('x')).rejects.toMatchObject({ status: 400 })
  })
  it('reads the job with GET /PreliminaryGrading, null before any start', async () => {
    const get = vi.fn().mockResolvedValueOnce({ job: job({ state: 'failed', reason: 'arc_timeout', finished_at: '2026-11-21T15:03:00Z' }) })
      .mockResolvedValueOnce({ job: null })
    const api = createSubmissionWorkspaceApi({ get, post200: vi.fn() })
    await expect(api.gradingStatus!('21')).resolves.toEqual({ jobId: '12', state: 'failed', reason: 'arc_timeout', requestedAt: '2026-11-21T15:00:00Z' })
    expect(get).toHaveBeenCalledWith('/PreliminaryGrading', undefined, { submission_id: '21' })
    await expect(api.gradingStatus!('21')).resolves.toBeNull()
  })
  it.each([
    { job: job({ submission_id: '22' }) }, { job: job({ state: 'paused' }) }, { job: job({ job_id: '0' }) },
    { job: job({ state: 'failed' }) }, { job: job({ reason: 'arc_timeout' }) }, { job: job({ state: 'failed', reason: 'ARC timed out' }) }, { job: job({ requested_at: 'soon' }) }, {},
  ])('refuses a grading reply that does not fit the contract %#', async (reply) => {
    const api = createSubmissionWorkspaceApi({ get: vi.fn().mockResolvedValue(reply), post200: vi.fn() })
    await expect(api.gradingStatus!('21')).rejects.toMatchObject({ status: 503 })
  })
  it('starts and reads draft summaries with /StartDraftSummary and /DraftSummary (task 19.2)', async () => {
    const post200 = vi.fn().mockResolvedValue({ job: job(), started: true })
    const get = vi.fn().mockResolvedValueOnce({ job: job({ state: 'done', finished_at: '2026-11-21T15:03:00Z' }) }).mockResolvedValueOnce({})
    const api = createSubmissionWorkspaceApi({ get, post200 })
    await expect(api.startSummary!('21')).resolves.toEqual({ jobId: '12', state: 'queued', reason: null, requestedAt: '2026-11-21T15:00:00Z' })
    expect(post200).toHaveBeenCalledWith('/StartDraftSummary', { submission_id: '21' }, undefined)
    await expect(api.summaryStatus!('21')).resolves.toMatchObject({ state: 'done' })
    expect(get).toHaveBeenCalledWith('/DraftSummary', undefined, { submission_id: '21' })
    await expect(api.summaryStatus!('21')).rejects.toMatchObject({ status: 503 })
    await expect(api.startSummary!('x')).rejects.toMatchObject({ status: 400 })
    expect(createSubmissionWorkspaceApi({ get: vi.fn() }).startSummary).toBeUndefined()
  })
  it('has no preliminary grading methods without a write client', () => {
    const api = createSubmissionWorkspaceApi({ get: vi.fn() })
    expect(api.startGrading).toBeUndefined()
    expect(api.gradingStatus).toBeUndefined()
  })
  it('reads saved scores from the workspace reply', () => {
    const value = { ...response(), my_scores: [{ criterion_id: '11', points: '4.00', decision: 'accepted', comment: null, ai_suggestion_id: '5', updated_at: 'x' }],
      ai_suggestions: [{ suggestion_id: '5', criterion_id: '11', suggested_points: '4.00', rationale: null }] }
    expect(parseSubmissionWorkspace(value, '21')).toMatchObject({ myScores: [{ points: '4.00' }], aiSuggestions: [{ suggestionId: '5' }] })
  })
})

describe('cited evidence from the workspace read', () => {
  it('turns each offered suggestion into checker-accepted citations', async () => {
    const detail = { aiSuggestions: [{ suggestionId: '5', criterionId: '11', suggestedPoints: '4.00', rationale: null, segmentIds: ['501', '502'] }] }
    const load = vi.fn().mockResolvedValue(detail)
    const signal = new AbortController().signal
    const evidence = createWorkspaceEvidenceApi({ load } as never)
    expect(evidence.kind).toBe('backend')
    await expect(evidence.load('21', signal)).resolves.toEqual({ submissionId: '21', criteria: [{ criterionId: '11', suggestionStatus: 'supported',
      citations: [{ segmentId: '501', validation: 'accepted' }, { segmentId: '502', validation: 'accepted' }] }] })
    expect(load).toHaveBeenCalledWith('21', signal)
  })
})

import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createSubmissionWorkspaceApi, parseSubmissionWorkspace, workspaceErrorMessage } from './submissionWorkspaceApi'

function response() {
  return { submission_id: '21', exam_id: '501', exam_title: 'Oral assessment', status: 'ready_for_grading', error_message: null,
    rubric: { total_points: '4.00', criteria: [{ criterion_id: '11', position: 1, name: 'Reasoning', description: 'Explain the reasoning.', max_points: '4.00',
      levels: [{ level_id: '31', label: 'Complete', points: '4.00', description: 'All steps are justified.' }] }] },
    transcript: { status: 'ready', speakers_swapped: true, attempts: 1, completed_at: '2026-11-09T12:00:00Z',
      segments: [{ segment_id: '41', segment_no: 1, start_ms: 0, end_ms: 2000, raw_speaker: 'SPEAKER_01', speaker: 'examiner', speaker_confidence: null, text: 'Explain your answer.' },
        { segment_id: '42', segment_no: 2, start_ms: 1500, end_ms: 5000, raw_speaker: 'SPEAKER_00', speaker: 'student', speaker_confidence: null, text: 'Here is my reasoning.' }] } }
}

describe('grading workspace read contract', () => {
  it('reuses stored rubric IDs/definitions and backend speaker roles, including overlapping utterances', () => {
    const parsed = parseSubmissionWorkspace(response(), '21')
    expect(parsed.rubric[0]).toMatchObject({ criterion_id: '11', description: 'Explain the reasoning.', levels: [{ level_id: '31' }] })
    expect(parsed.transcript).toMatchObject({ status: 'ready', speakersSwapped: true, segments: [
      { segmentId: '41', speaker: 'examiner', startMs: 0 }, { segmentId: '42', speaker: 'student', startMs: 1500 },
    ] })
    expect(JSON.stringify(parsed)).not.toContain('raw_speaker')
  })
  it.each(['pending', 'processing', 'failed', 'unavailable'])('accepts %s without inventing transcript segments', (status) => {
    const value = response(); value.transcript.status = status; value.transcript.segments = []
    expect(parseSubmissionWorkspace(value, '21').transcript).toMatchObject({ status, segments: [] })
  })
  it('accepts a real empty rubric and transcript', () => {
    const value = response(); value.rubric.criteria = []; value.rubric.total_points = '0.00'; value.transcript.segments = []
    expect(parseSubmissionWorkspace(value, '21')).toMatchObject({ rubric: [], transcript: { segments: [] } })
  })
  it('keeps the API segment-number order even when adjacent speaker timings overlap or start earlier', () => {
    const value = response(); value.transcript.segments[0].start_ms = 1000; value.transcript.segments[1].start_ms = 500
    expect(parseSubmissionWorkspace(value, '21').transcript.segments.map((segment) => segment.segmentNo)).toEqual([1, 2])
  })
  it.each([
    (value: ReturnType<typeof response>) => { value.submission_id = '22' },
    (value: ReturnType<typeof response>) => { value.transcript.segments[0].speaker = 'SPEAKER_01' },
    (value: ReturnType<typeof response>) => { value.transcript.segments[1].segment_id = '41' },
    (value: ReturnType<typeof response>) => { value.transcript.segments[1].segment_no = 1 },
    (value: ReturnType<typeof response>) => { value.transcript.segments[0].end_ms = 0 },
    (value: ReturnType<typeof response>) => { value.transcript.status = 'processing' },
    (value: ReturnType<typeof response>) => { value.rubric.criteria[0].levels[0].points = 'NaN' },
  ])('rejects mixed submissions, guessed roles, duplicate IDs and malformed evidence', (change) => {
    const value = response(); change(value)
    expect(() => parseSubmissionWorkspace(value, '21')).toThrow(ApiClientError)
  })
  it('loads the read endpoint using the existing authenticated client and cancellation signal', async () => {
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
})

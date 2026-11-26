import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { applySpeakerMapping, createSubmissionTranscriptApi, formatTranscriptTime, parseSpeakerMapping, parseSubmissionTranscript,
  TranscriptApiError } from './submissionTranscriptApi'

const SPEAKERS = [
  { raw_speaker: 'SPEAKER_00', speaker: 'student', speech_ms: 26000 },
  { raw_speaker: 'SPEAKER_01', speaker: 'examiner', speech_ms: 4000 },
]
const SEGMENTS = [
  { segment_id: '901', segment_no: 1, start_ms: 0, end_ms: 4000, speaker: 'examiner', raw_speaker: 'SPEAKER_01', text: 'Tell me about stacks.' },
  { segment_id: '902', segment_no: 2, start_ms: 4000, end_ms: 30000, speaker: 'student', raw_speaker: 'SPEAKER_00', text: 'Last in, first out.' },
]
function reply(change: Record<string, unknown> = {}) {
  return { submission_id: '21', speakers_swapped: false, speakers: SPEAKERS, speech_model: 'whisperx-large-v3',
    completed_at: '2026-11-08T10:00:00.123456Z', segments: SEGMENTS, ...change }
}
const swappedSpeakers = [{ ...SPEAKERS[0], speaker: 'examiner' }, { ...SPEAKERS[1], speaker: 'student' }]

describe('transcript reply boundary', () => {
  it('maps the contract reply and freezes it', () => {
    const transcript = parseSubmissionTranscript(reply(), '21')
    expect(transcript.segments.map((s) => [s.segmentNo, s.speaker, s.startMs, s.text])).toEqual([
      [1, 'examiner', 0, 'Tell me about stacks.'], [2, 'student', 4000, 'Last in, first out.']])
    expect(transcript.speakers[0]).toEqual({ rawSpeaker: 'SPEAKER_00', speaker: 'student', speechMs: 26000 })
    expect(Object.isFrozen(transcript)).toBe(true); expect(Object.isFrozen(transcript.segments[0])).toBe(true)
  })
  it.each([
    { submission_id: '22' }, { segments: [] }, { segments: [SEGMENTS[1]] }, { completed_at: 'yesterday' },
    { speech_model: '' }, { video_key: 'PRIVATE' }, { speakers: [SPEAKERS[0], SPEAKERS[0]] },
    { segments: [{ ...SEGMENTS[0], speaker: 'student' }, SEGMENTS[1]] },
    { segments: [{ ...SEGMENTS[0], raw_speaker: 'SPEAKER_09' }, SEGMENTS[1]] },
    { segments: [{ ...SEGMENTS[0], end_ms: 0 }, SEGMENTS[1]] },
    { segments: [{ ...SEGMENTS[0], text: 'bad\u0007bell' }, SEGMENTS[1]] },
    { segments: [{ ...SEGMENTS[0], segment_id: '902' }, SEGMENTS[1]] },
    { segments: [{ ...SEGMENTS[0], confidence: 0.9 }, SEGMENTS[1]] },
    { speakers: [{ ...SPEAKERS[0], speaker: 'teacher' }, SPEAKERS[1]] },
  ])('refuses an unusable reply %o', (change) => {
    expect(() => parseSubmissionTranscript(reply(change), '21')).toThrow(TranscriptApiError)
  })
  it('keeps line breaks in spoken text', () => {
    const transcript = parseSubmissionTranscript(reply({ segments: [{ ...SEGMENTS[0], text: 'Line one\nline two' }, SEGMENTS[1]] }), '21')
    expect(transcript.segments[0].text).toBe('Line one\nline two')
  })
  it('checks a swap reply against the state asked for', () => {
    const body = { submission_id: '21', speakers_swapped: true, speakers: swappedSpeakers }
    expect(parseSpeakerMapping(body, '21', true).speakersSwapped).toBe(true)
    expect(() => parseSpeakerMapping(body, '21', false)).toThrow(TranscriptApiError)
    expect(() => parseSpeakerMapping({ ...body, submission_id: '22' }, '21', true)).toThrow(TranscriptApiError)
  })
  it('relabels the shown segments from the swap reply', () => {
    const transcript = parseSubmissionTranscript(reply(), '21')
    const swapped = applySpeakerMapping(transcript, parseSpeakerMapping({ submission_id: '21', speakers_swapped: true, speakers: swappedSpeakers }, '21', true))
    expect(swapped.speakersSwapped).toBe(true)
    expect(swapped.segments.map((s) => s.speaker)).toEqual(['student', 'examiner'])
    expect(transcript.segments.map((s) => s.speaker)).toEqual(['examiner', 'student'])
  })
  it('formats segment start times', () => {
    expect([0, 4_999, 65_000, 3_600_000 + 61_000].map(formatTranscriptTime)).toEqual(['0:00', '0:04', '1:05', '1:01:01'])
  })
  it('accepts a corrected segment beside the same raw voice with its original role', () => {
    const segments = [{ ...SEGMENTS[0], speaker: 'student', original_speaker: 'examiner' }, SEGMENTS[1],
      { ...SEGMENTS[0], segment_id: '903', segment_no: 3, start_ms: 30000, end_ms: 34000 }]
    const transcript = parseSubmissionTranscript(reply({ segments, speaker_revision: 2, can_correct_speakers: true }), '21')
    expect(transcript.segments.map(s => [s.speaker, s.originalSpeaker])).toEqual([
      ['student', 'examiner'], ['student', undefined], ['examiner', undefined]])
    expect(transcript.speakerRevision).toBe(2)
    for (const baseline of ['student', 'unknown', null]) {
      expect(() => parseSubmissionTranscript(reply({ segments: [{ ...segments[0], original_speaker: baseline }] }), '21')).toThrow()
    }
    expect(() => parseSubmissionTranscript(reply({ speaker_revision: 0 }), '21')).toThrow()
  })
})

describe('transcript client', () => {
  function client(get: unknown = reply(), post: unknown = { submission_id: '21', speakers_swapped: true, speakers: swappedSpeakers }) {
    return {
      get: vi.fn(async () => { if (get instanceof Error) throw get; return get }),
      post200: vi.fn(async () => { if (post instanceof Error) throw post; return post }),
    }
  }
  it('reads GET /Transcript and posts the wanted state to POST /SwapSpeakers', async () => {
    const c = client()
    const api = createSubmissionTranscriptApi(c)
    expect((await api.load('21')).segments).toHaveLength(2)
    expect(c.get).toHaveBeenCalledWith('/Transcript', undefined, { submission_id: '21', annotations: 'true' })
    expect((await api.swap('21', true)).speakersSwapped).toBe(true)
    expect(c.post200).toHaveBeenCalledWith('/SwapSpeakers', { submission_id: '21', speakers_swapped: true }, undefined)
  })
  it('refuses an invalid ID without a request', async () => {
    const c = client()
    await expect(createSubmissionTranscriptApi(c).load('0')).rejects.toThrow(TranscriptApiError)
    await expect(createSubmissionTranscriptApi(c).swap('x', true)).rejects.toThrow(TranscriptApiError)
    expect(c.get).not.toHaveBeenCalled(); expect(c.post200).not.toHaveBeenCalled()
  })
  it('posts explicit segment and bulk targets and verifies the returned labels and revision', async () => {
    const body = reply({ speaker_revision: 5, can_correct_speakers: true,
      segments: [{ ...SEGMENTS[0], original_speaker: 'examiner', speaker: 'student' }, SEGMENTS[1]] })
    const c = client(body, body), api = createSubmissionTranscriptApi(c)
    const signal = new AbortController().signal
    const saved = await api.correct('21', 4, { scope: 'segment', segmentId: '901', speaker: 'student' }, signal)
    expect(c.post200).toHaveBeenCalledWith('/Transcript/Speakers', {
      submission_id: '21', expected_revision: 4, scope: 'segment', segment_id: '901', speaker: 'student',
    }, signal)
    expect(saved.segments[0].originalSpeaker).toBe('examiner')
    expect(await api.correct('21', 5, { scope: 'all_student' })).toEqual(saved)
    expect(c.post200).toHaveBeenLastCalledWith('/Transcript/Speakers', { submission_id: '21', expected_revision: 5, scope: 'all_student' }, undefined)
    await expect(api.correct('21', 4, { scope: 'segment', segmentId: '903', speaker: 'student' })).rejects.toThrow(TranscriptApiError)
    await expect(api.correct('21', 6, { scope: 'all_student' })).rejects.toThrow(TranscriptApiError)
    await expect(createSubmissionTranscriptApi(client(undefined, reply({ speaker_revision: 5, can_correct_speakers: true })))
      .correct('21', 4, { scope: 'all_student' })).rejects.toThrow(TranscriptApiError)
  })
  it('requires a valid target and reports conflicting writes as reloadable', async () => {
    const c = client(undefined, new ApiClientError(412, 'private'))
    const api = createSubmissionTranscriptApi(c)
    await expect(api.correct('21', 1, { scope: 'segment', segmentId: '0', speaker: 'student' })).rejects.toThrow()
    expect(c.post200).not.toHaveBeenCalled()
    await expect(api.correct('21', 1, { scope: 'all_student' })).rejects.toMatchObject({ kind: 'conflict' })
  })
  it.each([
    [409, false, 'not-ready'], [409, true, 'locked'], [403, false, 'forbidden'], [401, true, 'unauthorized'],
    [404, false, 'not-found'], [503, false, 'unavailable'], [500, true, 'unavailable'],
  ] as const)('maps status %i (write %s) to %s with a fixed message', async (status, write, kind) => {
    const error = new ApiClientError(status, 'PRIVATE server text')
    const api = createSubmissionTranscriptApi(client(error, error))
    const failure = await (write ? api.swap('21', true) : api.load('21')).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(TranscriptApiError)
    expect((failure as TranscriptApiError).kind).toBe(kind)
    expect((failure as Error).message).not.toContain('PRIVATE')
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SubmissionTranscriptPanel from './SubmissionTranscriptPanel'
import type { EvidenceScrollRequest } from './SubmissionTranscriptPanel'
import { evidenceScrollSegmentId } from '../lib/transcriptEvidenceScroll'
import { parseSubmissionTranscript } from '../lib/submissionTranscriptApi'
import type { SubmissionTranscript } from '../lib/submissionTranscriptApi'

const transcript = parseSubmissionTranscript({
  submission_id: '21', speakers_swapped: false, speech_model: 'whisperx-large-v3', completed_at: '2026-11-08T10:00:00Z',
  speaker_revision: 0, can_correct_speakers: true,
  speakers: [{ raw_speaker: 'SPEAKER_00', speaker: 'student', speech_ms: 26000 }, { raw_speaker: 'SPEAKER_01', speaker: 'examiner', speech_ms: 4000 }],
  segments: [
    { segment_id: '901', segment_no: 1, start_ms: 0, end_ms: 4000, speaker: 'examiner', raw_speaker: 'SPEAKER_01', text: 'Tell me about stacks.' },
    { segment_id: '902', segment_no: 2, start_ms: 65000, end_ms: 70000, speaker: 'student', raw_speaker: 'SPEAKER_00', text: 'Last in, first out.' },
  ],
}, '21')
const api = () => ({ load: vi.fn(), swap: vi.fn(), correct: vi.fn() })

describe('transcript panel', () => {
  it('renders loading without requesting during server rendering', () => {
    const a = api()
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={a} />)
    expect(html).toContain('Loading transcript'); expect(html).not.toContain('Swap Speaker')
    expect(a.load).not.toHaveBeenCalled()
  })
  it('lists labelled segments with seek buttons and the swap control', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={vi.fn()}
      initial={{ status: 'ready', transcript }} />)
    expect(html).toContain('All Student Speaker'); expect(html).toContain('Examiner'); expect(html).toContain('Student')
    expect(html).toContain('Tell me about stacks.'); expect(html).toContain('aria-label="Play from 1:05"')
    expect(html.match(/>Swap Speaker<\/button>/g)).toHaveLength(2)
    expect(html).toContain('Swap Speaker for segment 1 to Student')
    expect(html).toContain('Swap Speaker for segment 2 to Examiner')
    expect(html).toContain('role="region" aria-label="Transcript segments" tabindex="0"')
  })
  it('explains a swapped recording', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      initial={{ status: 'ready', transcript: { ...transcript, speakersSwapped: true } }} />)
    expect(html).toContain('A grader swapped the recording-wide Student and Examiner labels'); expect(html).not.toContain('Play from')
  })
  it('shows the saved correction and preserves the seek control on a read-only transcript', () => {
    const saved = { ...transcript, canCorrectSpeakers: false, segments: [
      { ...transcript.segments[0], speaker: 'student' as const, originalSpeaker: 'examiner' as const }, transcript.segments[1]] }
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={vi.fn()} initial={{ status: 'ready', transcript: saved }} />)
    expect(html).toContain('Swapped · was Examiner')
    expect(html).toContain('All segments are labeled Student.')
    expect(html).toContain('Speaker labels are read-only.')
    expect(html).not.toContain('>Swap Speaker</button>')
    expect(html).not.toContain('>All Student Speaker</button>')
    expect(html).toContain('aria-label="Play from 0:00"')
  })
  it('offers an explicit examiner label for an unknown speaker and restoration for a corrected unknown', () => {
    const segments = [{ ...transcript.segments[0], speaker: 'unknown' as const },
      { ...transcript.segments[1], originalSpeaker: 'unknown' as const }]
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} initial={{ status: 'ready', transcript: { ...transcript, segments } }} />)
    expect(html).toContain('Set segment 1 to Examiner')
    expect(html).toContain('Swap Speaker for segment 1 to Student')
    expect(html).toContain('Restore Other speaker for segment 2')
  })
  it('offers a re-check while transcription is still running', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      initial={{ status: 'not-ready', message: 'The transcript is not ready yet.' }} />)
    expect(html).toContain('The transcript is not ready yet.'); expect(html).toContain('Check again'); expect(html).not.toContain('Swap Speaker')
  })

  it('uses one complete native button per valid row and preserves legacy accessible seek labels', () => {
    const seek = vi.fn()
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={seek}
      initial={{ status: 'ready', transcript }} />)
    expect(html.match(/class="submission-transcript__row"/g)).toHaveLength(2)
    expect(html).toMatch(/<button[^>]*aria-label="Play from 0:00"[^>]*>[\s\S]*?Tell me about stacks\.[\s\S]*?<\/button>/)
    expect(html).toMatch(/<button[^>]*aria-label="Play from 1:05"[^>]*>[\s\S]*?Last in, first out\.[\s\S]*?<\/button>/)
    expect(html).not.toContain('<button type="button" class="submission-transcript__time"')
    expect(seek).not.toHaveBeenCalled()
  })

  it('marks only the interval containing actual playback seconds as current', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={vi.fn()} currentTime={65.125}
      initial={{ status: 'ready', transcript }} />)
    expect(html).toMatch(/data-segment-id="902" data-active="true" aria-current="time"/)
    expect(html.match(/data-active="true"/g)).toHaveLength(1)
    expect(html).toContain('submission-transcript__segment--active')
    expect(html).toContain('>Current</span>')
  })

  it.each([null, undefined, NaN, Infinity, -1, 4, 64.99, 70, 500])('clears current styling in gaps, at end, or without a valid player position: %s', (currentTime) => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} currentTime={currentTime}
      initial={{ status: 'ready', transcript }} />)
    expect(html).not.toContain('data-active="true"')
    expect(html).not.toContain('aria-current="time"')
  })

  it('keeps cited evidence independent of current playback, including a row that is both', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} currentTime={1}
      citedSegmentIds={['902', 'not-in-this-transcript']} initial={{ status: 'ready', transcript }} />)
    expect(html).toMatch(/data-segment-id="901" data-active="true" aria-current="time"/)
    expect(html).toMatch(/data-segment-id="902" data-cited="true"/)
    expect(html.match(/>Cited evidence<\/span>/g)).toHaveLength(1)
    const both = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} currentTime={65}
      citedSegmentIds={['902']} initial={{ status: 'ready', transcript }} />)
    expect(both).toMatch(/data-segment-id="902" data-active="true" data-cited="true"/)
    expect(both).toContain('submission-transcript__segment--active submission-transcript__segment--cited')
  })

  it('describes speaker, current/cited states and spoken words for each native seek button', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} currentTime={65} onSeek={vi.fn()}
      citedSegmentIds={['902']} initial={{ status: 'ready', transcript }} />)
    const description = /aria-label="Play from 1:05" aria-describedby="([^"]+)"/.exec(html)?.[1]
    expect(description).toBeDefined()
    const ids = description!.split(' ')
    expect(ids).toHaveLength(2)
    expect(html).toContain(`id="${ids[0]}" class="submission-transcript__segment-meta"`)
    expect(html).toContain(`id="${ids[1]}" class="submission-transcript__text"`)
    expect(html).toMatch(/class="submission-transcript__segment-meta">[\s\S]*?Student[\s\S]*?>Current<\/span>[\s\S]*?>Cited evidence<\/span>/)
  })

  it('does not call observation callbacks while rendering or refetch based on playback/citation props', () => {
    const onActiveSegmentChange = vi.fn(), onTranscriptChange = vi.fn(), a = api()
    renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={a} currentTime={65} citedSegmentIds={['901']}
      onActiveSegmentChange={onActiveSegmentChange} onTranscriptChange={onTranscriptChange} initial={{ status: 'ready', transcript }} />)
    expect(onActiveSegmentChange).not.toHaveBeenCalled(); expect(onTranscriptChange).not.toHaveBeenCalled()
    expect(a.load).not.toHaveBeenCalled(); expect(a.correct).not.toHaveBeenCalled()
  })

  it('renders an explicit empty state without unusable row controls', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      initial={{ status: 'ready', transcript: { ...transcript, segments: [] } }} />)
    expect(html).toContain('No transcript segments are available.')
    expect(html).not.toContain('Play from')
    expect(html).not.toContain('role="region"')
  })

  it('omits malformed/ambiguous injected rows and orders safe rows chronologically', () => {
    const injected = { ...transcript, segments: [
      transcript.segments[1], { ...transcript.segments[0], segmentId: 'bad', startMs: NaN },
      { ...transcript.segments[0], segmentId: 'duplicate' }, { ...transcript.segments[0], segmentId: 'duplicate', startMs: 50 },
      transcript.segments[0],
    ] } as SubmissionTranscript
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={vi.fn()} currentTime={1}
      initial={{ status: 'ready', transcript: injected }} />)
    expect(html).not.toContain('data-segment-id="bad"'); expect(html).not.toContain('data-segment-id="duplicate"')
    expect(html.indexOf('data-segment-id="901"')).toBeLessThan(html.indexOf('data-segment-id="902"'))
    expect(html.match(/class="submission-transcript__row"/g)).toHaveLength(2)
  })

  it('fails closed for an initial transcript belonging to another submission', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="22" api={api()} currentTime={1} onSeek={vi.fn()}
      initial={{ status: 'ready', transcript }} />)
    expect(html).toContain('could not be matched to this submission')
    expect(html).not.toContain('Tell me about stacks.'); expect(html).not.toContain('Swap Speaker')
    expect(html).not.toContain('Play from')
  })

  it('preserves service errors and failed-transcription messages without segment actions', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      initial={{ status: 'error', message: 'The transcript service is unavailable.' }} />)
    expect(html).toContain('role="alert"'); expect(html).toContain('The transcript service is unavailable.')
    expect(html).not.toContain('Swap Speaker'); expect(html).not.toContain('Play from')
    const failed = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} submissionStatus="error"
      initial={{ status: 'not-ready', message: 'Transcription failed. Check again for updated results.' }} />)
    expect(failed).toContain('role="alert"'); expect(failed).toContain('Check again')
  })

  it('starts follow enabled without moving a scroller or stealing focus during server rendering', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} currentTime={65}
      initial={{ status: 'ready', transcript }} />)
    expect(html).toContain('data-following="active"')
    expect(html).toContain('Following playback. Scroll to read freely.')
    expect(html).not.toContain('Resume following')
    expect(html).not.toContain('autofocus')
  })

  it('renders spoken markup as plain text', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={vi.fn()}
      initial={{ status: 'ready', transcript: { ...transcript, segments: [{ ...transcript.segments[0], text: '<script>synthetic</script>' }] } }} />)
    expect(html).toContain('&lt;script&gt;synthetic&lt;/script&gt;'); expect(html).not.toContain('<script>')
  })

  it('accepts a deliberate evidence request without seeking or scrolling during render', () => {
    const seek = vi.fn()
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={seek} currentTime={1}
      citedSegmentIds={['902', '902']} evidenceScrollRequest={{ submissionId: '21', segmentId: '902', activation: 1 }}
      initial={{ status: 'ready', transcript }} />)
    expect(html.match(/data-cited="true"/g)).toHaveLength(1)
    expect(html).toMatch(/data-segment-id="901" data-active="true"/)
    expect(html).toMatch(/data-segment-id="902" data-cited="true"/)
    expect(html).toContain('data-following="paused"')
    expect(html).toContain('Resume following')
    expect(html).not.toContain('autofocus')
    expect(seek).not.toHaveBeenCalled()
  })

  it('replaces evidence highlights while retaining the independent current-playback row', () => {
    const render = (ids: readonly string[]) => renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      currentTime={1} citedSegmentIds={ids} initial={{ status: 'ready', transcript }} />)
    const first = render(['901', '902']), second = render(['902']), empty = render([])
    expect(first.match(/data-cited="true"/g)).toHaveLength(2)
    expect(second.match(/data-cited="true"/g)).toHaveLength(1)
    expect(second).toMatch(/data-segment-id="901" data-active="true" aria-current="time"/)
    expect(second).toMatch(/data-segment-id="902" data-cited="true"/)
    expect(empty).not.toContain('data-cited="true"')
    expect(empty).toMatch(/data-segment-id="901" data-active="true" aria-current="time"/)
  })
})

describe('explicit evidence scroll boundary', () => {
  const request: EvidenceScrollRequest = { submissionId: '21', segmentId: '902', activation: 1 }
  const cited = new Set(['902']), valid = new Set(['901', '902'])

  it('accepts a known cited segment for this submission', () => {
    expect(evidenceScrollSegmentId(request, '21', cited, valid)).toBe('902')
  })

  it('rejects a request retained from another submission, even if the segment ID also exists', () => {
    expect(evidenceScrollSegmentId(request, '22', cited, valid)).toBeNull()
  })

  it('does not navigate to uncited or removed segments', () => {
    expect(evidenceScrollSegmentId(request, '21', new Set(), valid)).toBeNull()
    expect(evidenceScrollSegmentId(request, '21', cited, new Set(['901']))).toBeNull()
  })

  it.each([0, -1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])('ignores malformed activation %s', (activation) => {
    expect(evidenceScrollSegmentId({ ...request, activation }, '21', cited, valid)).toBeNull()
  })

  it.each([null, undefined, {}, { segmentId: '902', activation: 1 }, { ...request, segmentId: 902 },
    { ...request, activation: '1' }, { ...request, segmentId: 'missing' }])('ignores absent or malformed request %s', (value) => {
    expect(evidenceScrollSegmentId(value as EvidenceScrollRequest, '21', cited, valid)).toBeNull()
  })
})

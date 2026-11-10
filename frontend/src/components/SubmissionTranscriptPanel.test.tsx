import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SubmissionTranscriptPanel from './SubmissionTranscriptPanel'
import { parseSubmissionTranscript } from '../lib/submissionTranscriptApi'

const transcript = parseSubmissionTranscript({
  submission_id: '21', speakers_swapped: false, speech_model: 'whisperx-large-v3', completed_at: '2026-11-08T10:00:00Z',
  speakers: [{ raw_speaker: 'SPEAKER_00', speaker: 'student', speech_ms: 26000 }, { raw_speaker: 'SPEAKER_01', speaker: 'examiner', speech_ms: 4000 }],
  segments: [
    { segment_id: '901', segment_no: 1, start_ms: 0, end_ms: 4000, speaker: 'examiner', raw_speaker: 'SPEAKER_01', text: 'Tell me about stacks.' },
    { segment_id: '902', segment_no: 2, start_ms: 65000, end_ms: 70000, speaker: 'student', raw_speaker: 'SPEAKER_00', text: 'Last in, first out.' },
  ],
}, '21')
const api = () => ({ load: vi.fn(), swap: vi.fn() })

describe('transcript panel', () => {
  it('renders loading without requesting during server rendering', () => {
    const a = api()
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={a} />)
    expect(html).toContain('Loading transcript'); expect(html).not.toContain('Swap speakers')
    expect(a.load).not.toHaveBeenCalled()
  })
  it('lists labelled segments with seek buttons and the swap control', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()} onSeek={vi.fn()}
      initial={{ status: 'ready', transcript }} />)
    expect(html).toContain('Swap speakers'); expect(html).toContain('Examiner'); expect(html).toContain('Student')
    expect(html).toContain('Tell me about stacks.'); expect(html).toContain('aria-label="Play from 1:05"')
    expect(html).toContain('the person who speaks most is the student')
    expect(html).toContain('role="region" aria-label="Transcript segments" tabindex="0"')
  })
  it('explains a swapped recording', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      initial={{ status: 'ready', transcript: { ...transcript, speakersSwapped: true } }} />)
    expect(html).toContain('A grader swapped the Examiner and Student labels'); expect(html).not.toContain('Play from')
  })
  it('offers a re-check while transcription is still running', () => {
    const html = renderToStaticMarkup(<SubmissionTranscriptPanel submissionId="21" api={api()}
      initial={{ status: 'not-ready', message: 'The transcript is not ready yet.' }} />)
    expect(html).toContain('The transcript is not ready yet.'); expect(html).toContain('Check again'); expect(html).not.toContain('Swap speakers')
  })
})

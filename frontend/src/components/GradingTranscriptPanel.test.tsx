import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GradingTranscriptPanel from './GradingTranscriptPanel'
import type { WorkspaceTranscript } from '../lib/submissionWorkspaceApi'

function transcript(change: Partial<WorkspaceTranscript> = {}): WorkspaceTranscript {
  return { status: 'ready', speakersSwapped: false, attempts: 1, completedAt: '2026-11-09T12:00:00Z', segments: [
    { segmentId: '1', segmentNo: 1, startMs: 0, endMs: 12500, speaker: 'examiner', text: 'Please explain the reasoning.' },
    { segmentId: '2', segmentNo: 2, startMs: 12500, endMs: 63250, speaker: 'student', text: 'I began with the evidence.' },
    { segmentId: '3', segmentNo: 3, startMs: 63250, endMs: 65700, speaker: 'unknown', text: 'Additional words.' },
  ], ...change }
}

describe('grading transcript display', () => {
  it('shows supplied words, mapped speaker labels, counts and static timestamps', () => {
    const html = renderToStaticMarkup(<GradingTranscriptPanel transcript={transcript()} />)
    expect(html).toContain('3 segments'); expect(html).toContain('>Examiner</span>'); expect(html).toContain('>Student</span>')
    expect(html).toContain('>Unknown speaker</span>'); expect(html).toContain('00:00–00:12'); expect(html).toContain('01:03–01:05')
    expect(html).toContain('I began with the evidence.'); expect(html).toContain('aria-label="Transcript segments" tabindex="0"')
    expect(html).not.toContain('<button'); expect(html).not.toContain('href='); expect(html).not.toContain('aria-current')
  })
  it.each([
    ['pending', 'Waiting for transcription'], ['processing', 'Transcript processing'], ['failed', 'Transcription failed'], ['unavailable', 'A transcript is not available'],
  ] as const)('renders%s honestly and offers a read-only refresh', (status, message) => {
    const onRetry = vi.fn(), html = renderToStaticMarkup(<GradingTranscriptPanel transcript={transcript({ status, segments: [] })} onRetry={onRetry} />)
    expect(html).toContain(message); expect(html).toContain('Refresh transcript'); expect(onRetry).not.toHaveBeenCalled()
    expect(html).not.toContain('Retry transcription'); expect(html).not.toContain('Start transcription')
  })
  it('distinguishes empty ready results, absent transcript and loading', () => {
    expect(renderToStaticMarkup(<GradingTranscriptPanel transcript={transcript({ segments: [] })} />)).toContain('No transcript segments are available.')
    expect(renderToStaticMarkup(<GradingTranscriptPanel transcript={null} />)).toContain('A transcript is not available')
    const html = renderToStaticMarkup(<GradingTranscriptPanel transcript={null} loading onRetry={vi.fn()} />)
    expect(html).toContain('Loading transcript'); expect(html).toContain('aria-busy="true"')
    expect(html).toMatch(/disabled=""[^>]*>Refresh transcript/); expect(html).not.toContain('A transcript is not available')
  })
  it('retains supplied segments and displays an API failure without fabricating transcript content', () => {
    const html = renderToStaticMarkup(<GradingTranscriptPanel transcript={transcript()} error="Transcript could not be reloaded." onRetry={vi.fn()} />)
    expect(html).toContain('role="alert">Transcript could not be reloaded.'); expect(html).toContain('Additional words.')
    expect(html).not.toContain('A transcript is not available')
  })
  it('escapes transcript text and reports a singular segment count', () => {
    const source = transcript(), html = renderToStaticMarkup(<GradingTranscriptPanel transcript={transcript({ segments: [{ ...source.segments[0], text: '<script>words</script>' }] })} />)
    expect(html).toContain('1 segment'); expect(html).toContain('&lt;script&gt;words&lt;/script&gt;'); expect(html).not.toContain('<script>')
  })
})

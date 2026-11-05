import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import RecordingTranscript from './RecordingTranscript'
import type { RecordingTranscriptControls } from '../hooks/useRecordingTranscript'

function controls(changes: Partial<RecordingTranscriptControls> = {}): RecordingTranscriptControls {
  return { supported: true, status: 'idle', transcript: '', interimTranscript: '', error: null,
    start: vi.fn(() => true), stop: vi.fn(), cancel: vi.fn(), reset: vi.fn(), ...changes }
}
function render(speech = controls(), changes: { recording?: boolean; enabled?: boolean; disabled?: boolean; typedValue?: string } = {}) {
  return renderToStaticMarkup(createElement(RecordingTranscript, { speech, recording: false, typedValue: 'My typed answer', onTypedChange: vi.fn(), ...changes }))
}

describe('recording transcript panel', () => {
  it('renders accessible local-only fallback without starting speech or modifying parent text', () => {
    const speech = controls(), html = render(speech)
    expect(html).toContain('Live transcript')
    expect(html).toContain('Typed response (optional)')
    expect(html).toContain('>My typed answer</textarea>')
    expect(html).toContain('starts only after you begin recording')
    expect(html).toContain('not saved to the backend')
    expect(html).toMatch(/disabled=""[^>]*>Start live transcript/)
    expect(speech.start).not.toHaveBeenCalled(); expect(speech.reset).not.toHaveBeenCalled()
  })

  it('discloses remote processing and that recognition microphone can differ from selected video microphone', () => {
    const html = render()
    expect(html).toContain('may send audio to your browser provider')
    expect(html).toContain('browser’s default microphone')
    expect(html).toContain('different microphone for video')
  })

  it('requires current recording, opt-in and support before enabling explicit start', () => {
    expect(render(controls(), { recording: true })).toMatch(/<button type="button">Start live transcript/)
    expect(render(controls(), { recording: true, enabled: false })).toMatch(/disabled=""[^>]*>Start live transcript/)
    expect(render(controls({ supported: false, status: 'unsupported' }), { recording: true })).toMatch(/disabled=""[^>]*>Start live transcript/)
    expect(render(controls(), { recording: true, disabled: true })).toMatch(/disabled=""[^>]*>Start live transcript/)
  })

  it.each(['starting', 'listening', 'stopping'] as const)('prevents duplicate start during %s without disabling typed fallback', (status) => {
    const html = render(controls({ status }), { recording: true })
    expect(html).toMatch(/disabled=""[^>]*>Start live transcript/)
    expect(html).not.toMatch(/<textarea[^>]*disabled/)
    if (status !== 'stopping') expect(html).toMatch(/<button type="button">Stop live transcript/)
    else expect(html).toContain('Finishing the last words')
  })

  it('shows final and interim words separately, escaping both without overwriting typed fallback', () => {
    const html = render(controls({ status: 'listening', transcript: '<script>final</script>', interimTranscript: '<b>interim</b>' }), { recording: true })
    expect(html).toContain('aria-label="Final transcript"')
    expect(html).toContain('&lt;script&gt;final&lt;/script&gt;')
    expect(html).toContain('aria-label="Interim transcript"')
    expect(html).toContain('&lt;b&gt;interim&lt;/b&gt;')
    expect(html).toContain('>My typed answer</textarea>')
    expect(html).not.toContain('<script>')
  })

  it('keeps final text after Stop and offers no restart once video recording has ended', () => {
    const html = render(controls({ transcript: 'Final words for this take.' }))
    expect(html).toContain('Transcript kept for this take')
    expect(html).toContain('Final words for this take.')
    expect(html).toMatch(/disabled=""[^>]*>Start live transcript/)
  })

  it('offers explicit retry only while recording after a sanitized error', () => {
    const speech = controls({ status: 'error', error: 'The browser speech service is unavailable. You can keep typing.', transcript: 'Earlier words' })
    const html = render(speech, { recording: true })
    expect(html).toContain('role="alert"')
    expect(html).toMatch(/<button type="button">Retry live transcript/)
    expect(html).toContain('Earlier words')
    expect(html).not.toMatch(/<textarea[^>]*disabled/)
    expect(render(speech)).toMatch(/disabled=""[^>]*>Retry live transcript/)
  })

  it('keeps keyboard input available when unsupported or opted out', () => {
    const unsupported = render(controls({ supported: false, status: 'unsupported' }))
    expect(unsupported).toContain('unavailable in this browser')
    expect(unsupported).not.toMatch(/<textarea[^>]*disabled/)
    const off = render(controls(), { enabled: false })
    expect(off).toContain('Live transcription is off')
    expect(off).not.toMatch(/<textarea[^>]*disabled/)
  })

  it('uses unique label IDs for multiple question panels and respects explicit parent write locks', () => {
    const speech = controls()
    const html = renderToStaticMarkup(createElement('div', null,
      createElement(RecordingTranscript, { speech, recording: false, typedValue: 'one', onTypedChange: vi.fn() }),
      createElement(RecordingTranscript, { speech, recording: false, typedValue: 'two', onTypedChange: vi.fn(), disabled: true })))
    const ids = [...html.matchAll(/<textarea id="([^"]+)"/g)].map((match) => match[1])
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    expect(html).toMatch(/<textarea[^>]*disabled=""/)
  })
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import PushToTalkButton from './PushToTalkButton'
import type { PushToTalkButtonProps } from './PushToTalkButton'
import type { SpeechRecognitionControls } from '../hooks/useSpeechRecognition'

function actions() {
  return { start: vi.fn(() => true), stop: vi.fn(), cancel: vi.fn() }
}

function speech(overrides: Partial<SpeechRecognitionControls> = {}): SpeechRecognitionControls {
  return {
    supported: true, status: 'idle', transcript: '', interimTranscript: '', error: null,
    ...actions(), reset: vi.fn(), ...overrides,
  }
}

function render(overrides: Partial<PushToTalkButtonProps> = {}) {
  return renderToStaticMarkup(createElement(PushToTalkButton, { speech: speech(), ...overrides }))
}

describe('PushToTalkButton accessible rendering', () => {
  it('provides a non-form talk button without opening recognition on render', () => {
    const controls = speech()
    const html = render({ speech: controls })
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('aria-disabled="false"')
    expect(html).toContain('Hold to talk')
    expect(html).not.toContain('<form')
    expect(controls.start).not.toHaveBeenCalled()
    expect(controls.stop).not.toHaveBeenCalled()
    expect(controls.cancel).not.toHaveBeenCalled()
    expect(controls.reset).not.toHaveBeenCalled()
  })

  it('puts the browser-provider privacy notice before the explicit hold button', () => {
    const html = render()
    const privacy = 'Your browser may send audio to its speech provider; use only approved content'
    expect(html).toContain(privacy)
    expect(html.indexOf(privacy)).toBeLessThan(html.indexOf('<button'))
    expect(html).toMatch(/aria-describedby="[^"]+-privacy [^"]+-instructions [^"]+-status"/)
  })

  it.each(['idle', 'starting', 'listening', 'stopping', 'error', 'unsupported'] as const)(
    'always provides focused-keyboard and typed-grading alternatives when %s', (status) => {
      const html = render({ speech: speech({ status, supported: status !== 'unsupported' }) })
      expect(html).toContain('hold Space or Enter')
      expect(html).toContain('Press Escape to cancel')
      expect(html).toContain('always type comments and enter scores using the keyboard')
      expect(html).toContain('Dictation does not change a score or save grading.')
    },
  )

  it('distinguishes final words from temporary interim hypotheses without inventing text', () => {
    const html = render({ speech: speech({ transcript: 'Final test words', interimTranscript: 'temporary words' }) })
    expect(html).toContain('Recognized words')
    expect(html).toContain('Final test words')
    expect(html).toContain('Interim words — not final')
    expect(html).toContain('temporary words')
    expect(html).toContain('aria-live="polite" aria-atomic="true"')
    expect(html).not.toContain('No final words yet.')
  })

  it('renders empty final/interim states and review guidance', () => {
    const html = render()
    expect(html).toContain('No final words yet.')
    expect(html).toContain('No interim words.')
    expect(html).toContain('Review recognized words before using them.')
  })

  it('escapes recognized text and the hook’s safe error rather than treating them as HTML', () => {
    const html = render({ speech: speech({
      status: 'error', transcript: '<script>test</script>', interimTranscript: '<img onerror="test">',
      error: 'Microphone access was denied or blocked. You can keep typing.',
    }) })
    expect(html).toContain('&lt;script&gt;test&lt;/script&gt;')
    expect(html).toContain('&lt;img onerror=&quot;test&quot;&gt;')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img ')
    expect(html).toContain('role="alert"')
    expect(html).toContain('Microphone access was denied or blocked. You can keep typing.')
  })

  it('native-disables only the unsupported talk button and retains all guidance/output', () => {
    const html = render({ speech: speech({ supported: false, status: 'unsupported' }) })
    expect(html).toMatch(/<button[^>]* disabled=""/)
    expect(html).toContain('aria-disabled="true"')
    expect(html).toContain('Speech recognition is unavailable in this browser. You can keep typing.')
    expect(html).toContain('Recognized words')
    expect(html).not.toContain('<fieldset')
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('type="number"')
  })

  it.each(['starting', 'listening', 'stopping'] as const)(
    'keeps a busy %s button focusable so release/blur can finish a hold', (status) => {
      const html = render({ speech: speech({ status }) })
      expect(html).toContain('aria-disabled="true"')
      expect(html).not.toMatch(/<button[^>]*\sdisabled=/)
      expect(html).toContain('aria-pressed="false"')
      expect(html).toContain('role="status"')
    },
  )

  it('does not native-disable a supported externally disabled button mid-gesture', () => {
    const html = render({ disabled: true })
    expect(html).toContain('aria-disabled="true"')
    expect(html).not.toMatch(/<button[^>]*\sdisabled=/)
    expect(html).toContain('Speech capture is disabled. You can keep typing.')
  })

  it('permits safe retries from the error state without auto-starting', () => {
    const controls = speech({ status: 'error', error: 'No speech was detected. Hold the button to try again, or keep typing.' })
    const html = render({ speech: controls })
    expect(html).toContain('aria-disabled="false"')
    expect(html).not.toMatch(/<button[^>]*\sdisabled=/)
    expect(controls.start).not.toHaveBeenCalled()
  })

  it('uses unique per-instance output IDs and respects an optional button ID', () => {
    const html = renderToStaticMarkup(createElement('div', null,
      createElement(PushToTalkButton, { speech: speech(), id: 'review-dictation' }),
      createElement(PushToTalkButton, { speech: speech() }),
    ))
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
    expect(ids).toContain('review-dictation')
    expect(new Set(ids).size).toBe(ids.length)
    const descriptions = [...html.matchAll(/aria-describedby="([^"]+)"/g)]
      .flatMap((match) => match[1].split(' '))
    expect(descriptions.every((id) => ids.includes(id))).toBe(true)
  })
})

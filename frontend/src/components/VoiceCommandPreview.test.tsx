import { createElement, StrictMode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import VoiceCommandPreview from './VoiceCommandPreview'
import type { VoiceCommandPreviewProps } from './VoiceCommandPreview'
import type { VoiceCommandProposal } from '../lib/voiceCommandConfirmation'

const contextKey = 'synthetic-actor:submission-a:criterion-2:revision-1'
const proposal: VoiceCommandProposal = {
  id: 'proposal-1', contextKey, kind: 'change-criterion-score', criterionId: 'criterion-2',
  criterionLabel: 'criterion 2', fromPoints: 2, toPoints: 3, maxPoints: 5,
}
function props(overrides: Partial<VoiceCommandPreviewProps> = {}): VoiceCommandPreviewProps {
  return { proposal, contextKey, onConfirm: vi.fn(), onCancel: vi.fn(), ...overrides }
}
function render(overrides: Partial<VoiceCommandPreviewProps> = {}) {
  return renderToStaticMarkup(createElement(VoiceCommandPreview, props(overrides)))
}

describe('VoiceCommandPreview accessible, side-effect-free rendering', () => {
  it('shows the exact provisional action in a labelled, non-modal review region', () => {
    const html = render()
    expect(html).toContain('role="region"')
    expect(html).toContain('Review voice command')
    expect(html).toContain('Change criterion 2 from 2 points to 3 points?')
    expect(html).toContain('Criterion maximum: 5 points.')
    expect(html).toContain('aria-busy="false"')
    expect(html).toContain('role="status" aria-live="polite" aria-atomic="true"')
    expect(html).not.toContain('role="dialog"')
    expect(html).not.toContain('aria-modal')
    expect(html).not.toContain('<form')
    expect(html.match(/type="button"/g)).toHaveLength(2)
    expect(html).not.toContain('disabled=""')
  })

  it('never saves or cancels from initial/StrictMode render', () => {
    const input = props()
    renderToStaticMarkup(createElement(StrictMode, null, createElement(VoiceCommandPreview, input)))
    expect(input.onConfirm).not.toHaveBeenCalled()
    expect(input.onCancel).not.toHaveBeenCalled()
  })

  it('does not render a phantom command when no proposal exists', () => {
    const input = props({ proposal: null })
    expect(renderToStaticMarkup(createElement(VoiceCommandPreview, input))).toBe('')
    expect(input.onConfirm).not.toHaveBeenCalled()
    expect(input.onCancel).not.toHaveBeenCalled()
  })

  it('rejects a stale context with a safe alert, disabled confirmation and local Dismiss', () => {
    const html = render({ contextKey: 'different-submission' })
    expect(html).toContain('Proposal unavailable.')
    expect(html).toContain('role="alert"')
    expect(html).toContain('No confirmation was requested.')
    expect(html.match(/disabled=""/g)).toHaveLength(1)
    expect(html).toContain('>Dismiss</button>')
    expect(html).toContain('No confirmation handler will be called.')
    expect(html).not.toContain('Change criterion 2')
  })

  it('disables Confirm when the parent forbids writes but keeps Cancel available', () => {
    const html = render({ disabled: true })
    expect(html).toContain('Confirmation is disabled by the grading screen.')
    expect(html).toMatch(/<button[^>]*class="voice-command-preview__confirm"[^>]*disabled=""/)
    expect(html).not.toMatch(/<button[^>]*class="voice-command-preview__cancel"[^>]*disabled=/)
    expect(html.match(/disabled=""/g)).toHaveLength(1)
  })

  it('keeps keyboard grading independent and explains explicit confirmation and cancellation', () => {
    const html = render()
    expect(html).toContain('Only Confirm requests this change.')
    expect(html).toContain('use Cancel or Escape to discard it')
    expect(html).toContain('Your keyboard grading draft stays independent.')
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('type="number"')
    expect(html).not.toContain('type="submit"')
  })

  it('renders proposal labels as escaped plain text, never HTML or browser instructions', () => {
    const html = render({ proposal: { ...proposal, criterionLabel: '<script>alert("test")</script>' } })
    expect(html).toContain('&lt;script&gt;alert(&quot;test&quot;)&lt;/script&gt;')
    expect(html).not.toContain('<script>')
    expect(html).toContain('<bdi>')
  })

  it('uses distinct valid label/description IDs for multiple independent review regions', () => {
    const html = renderToStaticMarkup(createElement('div', null,
      createElement(VoiceCommandPreview, props()), createElement(VoiceCommandPreview, props()),
    ))
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
    expect(ids).toHaveLength(6)
    expect(new Set(ids).size).toBe(ids.length)
    const references = [...html.matchAll(/aria-(?:labelledby|describedby)="([^"]+)"/g)]
      .flatMap((match) => match[1].split(' '))
    expect(references.every((id) => ids.includes(id))).toBe(true)
  })
})

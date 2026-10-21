import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import VoiceCommandConfirmationPreview from './VoiceCommandConfirmationPreview'

describe('sample voice-command confirmation preview', () => {
  it('makes the parser/persistence boundary explicit and starts with zero handler calls', () => {
    const html = renderToStaticMarkup(createElement(VoiceCommandConfirmationPreview))
    expect(html).toContain('Task 14.3 · sample command confirmation')
    expect(html).toContain('parser is not connected')
    expect(html).toContain('not end-to-end grade persistence')
    expect(html).toContain('data-testid="command-handler-calls">0</strong>')
    expect(html).toContain('data-testid="command-completed">0</strong>')
    expect(html).not.toContain('Change criterion 2 from')
  })

  it('keeps independent keyboard controls and explicit synthetic reconciliation available', () => {
    const html = renderToStaticMarkup(createElement(VoiceCommandConfirmationPreview))
    expect(html).toContain('Criterion 2 points (keyboard)')
    expect(html).toContain('Sample command-demo notes')
    expect(html).toContain('for="voice-command-demo-notes">Sample command-demo notes</label><textarea')
    expect(html).toContain('for="voice-command-demo-target">Sample grading target</label><select')
    expect(html).toContain('for="voice-command-demo-outcome">Injected confirmation outcome</label><select')
    expect(html).toContain('Reload synthetic grade')
    expect(html).toContain('Propose sample increase')
    expect(html).toContain('Propose out-of-range sample')
    expect(html).not.toMatch(/<textarea[^>]*disabled/)
    expect(html).not.toContain('localStorage')
  })
})

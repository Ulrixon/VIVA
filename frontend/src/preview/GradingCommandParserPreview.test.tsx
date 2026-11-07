import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import GradingCommandParserPreview from './GradingCommandParserPreview'

describe('sample grading command parser preview', () => {
  it('labels the sample, starts empty and keeps AI fallback off by default', () => {
    const html = renderToStaticMarkup(createElement(GradingCommandParserPreview))
    expect(html).toContain('Task 14.2 · grading command parser')
    expect(html).toContain('nothing changes until you confirm it')
    expect(html).toContain('Say or type a command')
    expect(html).toMatch(/<option value="off" selected="">Off · standard commands only<\/option>/)
    expect(html).toContain('not a model')
    expect(html).toContain('data-testid="command-demo-points">3</strong>')
    expect(html).not.toContain('Structured command')
  })

  it('offers an editable command box, examples and an independent keyboard score', () => {
    const html = renderToStaticMarkup(createElement(GradingCommandParserPreview))
    expect(html).toMatch(/<label for="grading-command-demo-text"[^>]*>Command<\/label>/)
    expect(html).not.toMatch(/<input[^>]*id="grading-command-demo-text"[^>]*disabled/)
    expect(html).toContain('>give her 4</button>')
    expect(html).toContain('Accuracy points (keyboard)')
  })

  it('enables "Use recognized words" only when speech produced words', () => {
    expect(renderToStaticMarkup(createElement(GradingCommandParserPreview))).toMatch(/<button[^>]*disabled=""[^>]*>Use recognized words/)
    expect(renderToStaticMarkup(createElement(GradingCommandParserPreview, { recognizedText: 'give her 4' })))
      .not.toMatch(/<button[^>]*disabled=""[^>]*>Use recognized words/)
  })
})

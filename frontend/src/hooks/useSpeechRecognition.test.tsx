import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSpeechRecognition } from './useSpeechRecognition'

function Probe() {
  const speech = useSpeechRecognition()
  return createElement('output', null, JSON.stringify({
    supported: speech.supported, status: speech.status, transcript: speech.transcript,
    interimTranscript: speech.interimTranscript, error: speech.error,
    controls: [speech.start, speech.stop, speech.cancel, speech.reset].every((item) => typeof item === 'function'),
  }))
}

afterEach(() => vi.unstubAllGlobals())

describe('speech hook server rendering', () => {
  it('renders a deterministic unsupported snapshot without browser globals or microphone work', () => {
    vi.stubGlobal('window', undefined)
    expect(renderToStaticMarkup(createElement(Probe))).toContain('&quot;status&quot;:&quot;unsupported&quot;')
    expect(renderToStaticMarkup(createElement(Probe))).toContain('&quot;controls&quot;:true')
  })

  it('does not instantiate browser recognition even when server rendering has a feature-detection stub', () => {
    const recognition = vi.fn()
    const fetcher = vi.fn()
    vi.stubGlobal('window', { isSecureContext: true, SpeechRecognition: recognition })
    vi.stubGlobal('fetch', fetcher)
    const html = renderToStaticMarkup(createElement(Probe))
    expect(html).toContain('&quot;supported&quot;:false')
    expect(html).toContain('&quot;transcript&quot;:&quot;&quot;')
    expect(recognition).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })
})

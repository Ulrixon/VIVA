import { describe, expect, it, vi } from 'vitest'
import { videoPlayerSource } from './videoPlayerSource'

describe('opaque signed video source selection', () => {
  it('prefers explicit server MIME over the path and does not probe native support', () => {
    const canPlay = vi.fn(() => '')
    expect(videoPlayerSource('https://storage.invalid/video.mp4?signature=synthetic', 'video/webm', canPlay)).toEqual({ src: 'https://storage.invalid/video.mp4?signature=synthetic', type: 'video/webm' })
    expect(canPlay).not.toHaveBeenCalled()
  })
  it.each([['MP4', 'video/mp4'], ['webm', 'video/webm']])('uses a%s path extension without reading or changing signed query bytes', (ext, type) => {
    const url = `https://storage.invalid/private.${ext}?X-Amz-Signature=synthetic%2Bvalue&response-content-type=video%2Fother`
    const canPlay = vi.fn(() => '')
    expect(videoPlayerSource(url, undefined, canPlay)).toEqual({ src: url, type })
    expect(canPlay).not.toHaveBeenCalled()
  })
  it('selects the native Html5 handler for an extensionless signed path without extra network requests', () => {
    const url = 'https://storage.invalid/signed?signature=synthetic&filename=misleading.webm'
    const canPlay = vi.fn(() => 'probably')
    expect(videoPlayerSource(url, undefined, canPlay)).toEqual({ src: url, type: 'video/mp4' })
    expect(canPlay).toHaveBeenCalledExactlyOnceWith('video/mp4')
  })
  it('uses WebM as the native-handler hint when the browser cannot select MP4', () => {
    const url = 'https://storage.invalid/signed?synthetic'
    const canPlay = vi.fn((type: string) => type === 'video/webm' ? 'maybe' : '')
    expect(videoPlayerSource(url, undefined, canPlay)).toEqual({ src: url, type: 'video/webm' })
    expect(canPlay.mock.calls).toEqual([['video/mp4'], ['video/webm']])
  })
  it('leaves unsupported codecs to the existing player error UI and tolerates capability exceptions', () => {
    const url = 'https://storage.invalid/signed?synthetic'
    expect(videoPlayerSource(url, undefined, () => '')).toEqual({ src: url })
    expect(videoPlayerSource(url, undefined, () => { throw new Error('Unavailable') })).toEqual({ src: url })
  })
})

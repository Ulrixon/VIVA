import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type Player from 'video.js/dist/types/player'
import SubmissionVideoPlayer from './SubmissionVideoPlayer'
import { sanitizeVideoPlayerErrors } from '../lib/videoPlayerErrors'

describe('submission video player presentation and private diagnostics', () => {
  it('renders loading safely without calling the API or initializing media on the server', () => {
    const loadPlayback = vi.fn(), onPlaybackTimeChange = vi.fn()
    const html = renderToStaticMarkup(<SubmissionVideoPlayer submissionId="21" loadPlayback={loadPlayback} onPlaybackTimeChange={onPlaybackTimeChange} />)
    expect(loadPlayback).not.toHaveBeenCalled()
    expect(onPlaybackTimeChange).not.toHaveBeenCalled()
    expect(html).toContain('Student response video'); expect(html).toContain('Loading submission video')
    expect(html).toContain('data-vjs-player'); expect(html).toContain('Refresh viewing link')
    expect(html).toMatch(/disabled=""[^>]*>Refresh viewing link/)
    expect(html).toContain('0.5×–2×'); expect(html).not.toContain('<video')
  })
  it('escapes the title and submission label without rendering a signed link', () => {
    const html = renderToStaticMarkup(<SubmissionVideoPlayer submissionId="<21>" title="<script>private</script>" loadPlayback={vi.fn()} />)
    expect(html).toContain('&lt;21&gt;'); expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>'); expect(html).not.toContain('href=')
  })
  it.each([
    { code: 2, message: 'https://storage.invalid/private?signature=secret', details: { private: 'secret' } },
    'Private URL or API response', 4, { code: 999, message: 'SECRET' },
  ])('strips sensitive messages/details before this player logs errors %o', (error) => {
    const original = vi.fn(), player = { error: original } as unknown as Player
    sanitizeVideoPlayerErrors(player)
    player.error(error as Parameters<Player['error']>[0])
    expect(original).toHaveBeenCalledWith({ code: typeof error === 'number' ? error : typeof error === 'object' && error.code === 2 ? 2 : 0,
      message: 'Video playback failed.' })
    expect(JSON.stringify(original.mock.calls)).not.toMatch(/secret|private\?|SECRET|Private URL/)
  })
  it('keeps getter and clear-error calls intact and does not mutate the global logger', () => {
    const current = { code: 2 }, original = vi.fn(() => current), player = { error: original } as unknown as Player
    sanitizeVideoPlayerErrors(player)
    expect(player.error()).toBe(current); player.error(null)
    expect(original.mock.calls).toEqual([[undefined], [null]])
  })
})

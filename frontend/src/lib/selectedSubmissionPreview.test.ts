import { describe, expect, it, vi } from 'vitest'
import { createSelectedSubmissionPreview } from './selectedSubmissionPreview'

const video = () => new File(['synthetic recording'], 'answer.webm', { type: 'video/webm;codecs=vp8,opus' })
const pdf = () => new File(['%PDF-1.7\nsynthetic report'], 'report.pdf', { type: 'application/pdf' })

function environment() {
  const createObjectURL = vi.fn((_file: Blob) => `blob:synthetic-preview-${createObjectURL.mock.calls.length}`)
  const revokeObjectURL = vi.fn((_url: string) => {})
  return { createObjectURL, revokeObjectURL }
}

describe('selected submission preview URL ownership', () => {
  it('does not allocate or read a selected File during construction/server rendering', () => {
    const env = environment(), preview = createSelectedSubmissionPreview(video(), 'video', env)
    expect(preview.getServerSnapshot()).toEqual({ status: 'loading', url: null, error: null })
    expect(preview.getSnapshot().url).toBeNull()
    expect(env.createObjectURL).not.toHaveBeenCalled(); expect(env.revokeObjectURL).not.toHaveBeenCalled()
  })

  it('owns one URL for the exact selected File, keeping it stable until disposal', () => {
    const env = environment(), file = video(), preview = createSelectedSubmissionPreview(file, 'video', env)
    const listener = vi.fn(); preview.subscribe(listener)
    preview.start(); const ready = preview.getSnapshot()
    expect(env.createObjectURL).toHaveBeenCalledExactlyOnceWith(file)
    expect(ready).toEqual({ status: 'ready', url: 'blob:synthetic-preview-1', error: null })
    preview.start(); preview.start()
    expect(preview.getSnapshot()).toBe(ready)
    expect(listener).toHaveBeenCalledOnce(); expect(env.revokeObjectURL).not.toHaveBeenCalled()
    preview.dispose(); preview.dispose()
    expect(env.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(ready.url)
    expect(preview.getSnapshot().url).toBeNull()
    expect(file.size).toBeGreaterThan(0)
  })

  it('supports StrictMode setup replay without retaining old subscriptions or reusing a revoked URL', () => {
    const env = environment(), preview = createSelectedSubmissionPreview(pdf(), 'report', env)
    const old = vi.fn(); preview.subscribe(old); preview.start(); preview.dispose()
    const calls = old.mock.calls.length
    const current = vi.fn(); preview.subscribe(current); preview.start()
    expect(preview.getSnapshot().url).toBe('blob:synthetic-preview-2')
    expect(env.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:synthetic-preview-1')
    expect(old).toHaveBeenCalledTimes(calls); expect(current).toHaveBeenCalledOnce()
    preview.dispose(); expect(env.revokeObjectURL.mock.calls.map(([url]) => url)).toEqual(['blob:synthetic-preview-1', 'blob:synthetic-preview-2'])
  })

  it('separates replacement Files even if their names, types and byte counts match', () => {
    const env = environment(), first = video(), second = video()
    const a = createSelectedSubmissionPreview(first, 'video', env)
    const b = createSelectedSubmissionPreview(second, 'video', env)
    a.start(); b.start()
    expect(a.getSnapshot().url).not.toBe(b.getSnapshot().url)
    a.dispose()
    expect(b.getSnapshot().url).toBe('blob:synthetic-preview-2')
    expect(env.createObjectURL.mock.calls.map(([file]) => file)).toEqual([first, second])
    b.dispose(); expect(env.revokeObjectURL).toHaveBeenCalledTimes(2)
  })

  it('allows an unsubscribed consumer to leave without cancelling another preview owner', () => {
    const env = environment(), preview = createSelectedSubmissionPreview(pdf(), 'report', env)
    const subscriber = vi.fn(), unsubscribe = preview.subscribe(subscriber)
    unsubscribe(); preview.start()
    expect(subscriber).not.toHaveBeenCalled(); expect(preview.getSnapshot().status).toBe('ready')
    preview.dispose(); expect(env.revokeObjectURL).toHaveBeenCalledOnce()
  })

  it('reports unsupported browser URL creation without crashing or losing the File', () => {
    const file = pdf(), env = { createObjectURL: vi.fn(() => { throw new Error('unavailable') }), revokeObjectURL: vi.fn() }
    const preview = createSelectedSubmissionPreview(file, 'report', env)
    expect(() => preview.start()).not.toThrow()
    expect(preview.getSnapshot()).toMatchObject({ status: 'unavailable', url: null })
    expect(preview.getSnapshot().error).toContain('still available for upload')
    expect(file.name).toBe('report.pdf'); expect(file.size).toBeGreaterThan(0)
    preview.dispose(); expect(env.revokeObjectURL).not.toHaveBeenCalled()
  })

  it.each([
    ['video', new File([], 'empty.mp4', { type: 'video/mp4' })],
    ['video', new File(['text'], 'answer.txt', { type: 'text/plain' })],
    ['report', new File(['text'], 'report.html', { type: 'text/html' })],
    ['report', new File(['text'], 'report', { type: '' })],
  ] as const)('does not create an embedded resource for an unusable %s File', (kind, file) => {
    const env = environment(), preview = createSelectedSubmissionPreview(file, kind, env)
    preview.start()
    expect(preview.getSnapshot().status).toBe('unavailable'); expect(env.createObjectURL).not.toHaveBeenCalled()
    preview.dispose()
  })

  it('supports a PDF selected from a browser that provides an empty MIME type', () => {
    const env = environment(), preview = createSelectedSubmissionPreview(new File(['%PDF-1.7'], 'REPORT.PDF'), 'report', env)
    preview.start(); expect(preview.getSnapshot().status).toBe('ready'); preview.dispose()
  })

  it('refuses a non-blob resource URL instead of embedding an arbitrary destination', () => {
    const preview = createSelectedSubmissionPreview(pdf(), 'report', { createObjectURL: () => 'https://example.invalid/file.pdf', revokeObjectURL: vi.fn() })
    preview.start(); expect(preview.getSnapshot().url).toBeNull(); expect(preview.getSnapshot().status).toBe('unavailable')
  })
})

import { describe, expect, it, vi } from 'vitest'
import { revealRecording } from './revealRecording'

// Task 16.3: an evidence jump brings an off-screen video into view, and leaves a visible one alone.
function area(top: number, bottom: number, media = true) {
  const box = { top, bottom, getBoundingClientRect: () => ({ top, bottom }), scrollIntoView: vi.fn() }
  const outer = { ...box, scrollIntoView: vi.fn(), querySelector: vi.fn(() => media ? box : null) }
  return { outer: outer as unknown as HTMLElement, media: media ? box : outer }
}
const view = (reduce = false) => ({ innerHeight: 800, matchMedia: vi.fn(() => ({ matches: reduce })) as unknown as Window['matchMedia'] })

describe('revealRecording', () => {
  it('leaves a fully visible video where it is', () => {
    const { outer, media } = area(100, 400)
    revealRecording(outer, view())
    expect(media.scrollIntoView).not.toHaveBeenCalled()
  })

  it.each([[900, 1100], [-300, -50], [600, 950]])('scrolls a video at %i–%i into the middle of the screen', (top, bottom) => {
    const { outer, media } = area(top, bottom)
    revealRecording(outer, view())
    expect(media.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
  })

  it('jumps without animation when the student asks for reduced motion', () => {
    const { outer, media } = area(900, 1100)
    revealRecording(outer, view(true))
    expect(media.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
  })

  it('falls back to the recording area, and does nothing without one', () => {
    const { outer } = area(900, 1100, false)
    revealRecording(outer, view())
    expect(outer.scrollIntoView).toHaveBeenCalledOnce()
    expect(() => revealRecording(null, view())).not.toThrow()
  })
})

/**
 * Task 16.3: an evidence jump also brings the video into view when it is off screen. On a phone the
 * recording sits below the criteria, so a jump would otherwise seek a video the student cannot see.
 */
export function revealRecording(area: HTMLElement | null, view: Pick<Window, 'innerHeight' | 'matchMedia'> = window) {
  const media = area?.querySelector<HTMLElement>('.submission-video__media') ?? area
  if (!media) return
  const box = media.getBoundingClientRect()
  if (box.top >= 0 && box.bottom <= view.innerHeight) return
  const still = view.matchMedia('(prefers-reduced-motion: reduce)').matches
  media.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' })
}

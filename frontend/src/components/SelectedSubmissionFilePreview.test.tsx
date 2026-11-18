import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SelectedSubmissionFilePreview, { SelectedSubmissionFilePreviewView } from './SelectedSubmissionFilePreview'

const ready = { status: 'ready', url: 'blob:synthetic-selected-file', error: null } as const

describe('final selected-file preview', () => {
  it('prepares the local preview after mount, without allocating during rendering', () => {
    const create = vi.spyOn(URL, 'createObjectURL')
    const html = renderToStaticMarkup(<SelectedSubmissionFilePreview file={new File(['synthetic'], 'final.webm', { type: 'video/webm' })} kind="video" label="Final video preview" />)
    expect(html).toContain('Final video preview'); expect(html).toContain('final.webm')
    expect(html).toContain('Preparing selected video preview')
    expect(html).not.toContain('src='); expect(create).not.toHaveBeenCalled()
    create.mockRestore()
  })

  it('offers labelled native video controls without autoplay and always keeps a review fallback', () => {
    const html = renderToStaticMarkup(<SelectedSubmissionFilePreviewView kind="video" label="Final video preview" fileName="final.webm" state={ready} />)
    expect(html).toMatch(/<video[^>]+src="blob:synthetic-selected-file"[^>]+controls=""/)
    expect(html).toContain('aria-label="Final video preview"'); expect(html).toContain('playsInline=""')
    expect(html).not.toContain('autoPlay'); expect(html).not.toContain('autoplay'); expect(html).not.toContain('<iframe')
    expect(html).toContain('Open selected video'); expect(html).toContain('Download selected video')
    expect(html).toContain('download="final.webm"'); expect(html).toContain('rel="noopener noreferrer"')
  })

  it('renders the selected PDF inline with named open/download fallback links', () => {
    const html = renderToStaticMarkup(<SelectedSubmissionFilePreviewView kind="report" label="Final PDF report preview" fileName="final.pdf" state={ready} />)
    expect(html).toContain('<iframe'); expect(html).toContain('title="Final PDF report preview"')
    expect(html).toContain('src="blob:synthetic-selected-file"'); expect(html).not.toContain('<video')
    expect(html).toContain('If the PDF preview does not appear')
    expect(html).toContain('Open selected PDF'); expect(html).toContain('Download selected PDF')
    expect(html).toContain('download="final.pdf"'); expect(html).toContain('referrerPolicy="no-referrer"')
  })

  it('keeps links available when the browser cannot decode the selected video', () => {
    const html = renderToStaticMarkup(<SelectedSubmissionFilePreviewView kind="video" label="Final video preview" fileName="final.webm" state={ready} videoFailed />)
    expect(html).toContain('role="alert"'); expect(html).toContain('could not play the selected video')
    expect(html).toContain('Open selected video'); expect(html).toContain('Download selected video')
  })

  it('shows an unavailable preview without a misleading playable resource', () => {
    const html = renderToStaticMarkup(<SelectedSubmissionFilePreviewView kind="report" label="Final PDF report preview" fileName="final.pdf"
      state={{ status: 'unavailable', url: null, error: 'Your selected file is still available for upload.' }} />)
    expect(html).toContain('role="alert"'); expect(html).toContain('still available for upload')
    expect(html).not.toContain('<iframe'); expect(html).not.toContain('href=')
  })

  it('escapes filenames as text and download attributes', () => {
    const html = renderToStaticMarkup(<SelectedSubmissionFilePreviewView kind="report" label="Final PDF report preview" fileName={'<img onerror="bad">.pdf'} state={ready} />)
    expect(html).not.toContain('<img'); expect(html).toContain('&lt;img onerror=')
  })
})

import { describe, expect, it, vi } from 'vitest'
import { fetchSubmissionReport, reportFilename, reportLinkExpired, SUBMISSION_REPORT_LIMIT } from './submissionReport'

function link(change = {}) { return { url: 'https://storage.invalid/report?signature=synthetic', expiresAt: new Date(Date.now() + 900000).toISOString(), ...change } }
const bytes = new TextEncoder().encode('%PDF-1.7\nsynthetic report only')
describe('signed written-report download', () => {
  it('fetches only the signed GET with no cookies/bearer, validates bytes and returns a PDF Blob', async () => {
    const fetcher = vi.fn(async () => new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/pdf' } })), signal = new AbortController().signal, report = link()
    const file = await fetchSubmissionReport(report, signal, fetcher)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(report.url, { method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal })
    expect(file.type).toBe('application/pdf'); expect(await file.text()).toBe(new TextDecoder().decode(bytes))
  })
  it('allows a valid PDF delivered as octet-stream when the PDF header matches', async () => {
    const file = await fetchSubmissionReport(link(), new AbortController().signal, async () => new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }))
    expect(file.size).toBe(bytes.byteLength)
  })
  it.each(['2020-01-01T00:00:00Z', 'yesterday'])('rejects expired or invalid grants%s before making a request', async (expiresAt) => {
    const fetcher = vi.fn()
    expect(reportLinkExpired(link({ expiresAt }))).toBe(true)
    await expect(fetchSubmissionReport(link({ expiresAt }), new AbortController().signal, fetcher)).rejects.toMatchObject({ refreshRequired: true })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it.each([401, 403, 404, 500])('requests explicit reauthorization for storage%s without reflecting its response body', async (status) => {
    const fetcher = vi.fn(async () => new Response('PRIVATE signed URL and internal storage error', { status }))
    await expect(fetchSubmissionReport(link(), new AbortController().signal, fetcher)).rejects.toMatchObject({ refreshRequired: true })
    try { await fetchSubmissionReport(link(), new AbortController().signal, fetcher) } catch (error) { expect((error as Error).message).not.toMatch(/PRIVATE|signed URL|internal storage/) }
  })
  it.each([
    { body: '%PDF-1.7\nvalid but wrongly typed', type: 'text/html' },
    { body: '<html>not a PDF</html>', type: 'application/pdf' },
    { body: '', type: 'application/pdf' },
  ])('refuses a mislabeled or invalid PDF %o', async ({ body, type }) => {
    await expect(fetchSubmissionReport(link(), new AbortController().signal, async () => new Response(body, { headers: { 'Content-Type': type } }))).rejects.toThrow('not a valid PDF')
  })
  it('rejects an oversized Content-Length before consuming the body', async () => {
    const response = new Response(bytes, { headers: { 'Content-Length': String(SUBMISSION_REPORT_LIMIT + 1) } }), spy = vi.spyOn(response.body!, 'getReader'), cancel = vi.spyOn(response.body!, 'cancel')
    await expect(fetchSubmissionReport(link(), new AbortController().signal, async () => response)).rejects.toThrow('25 MiB')
    expect(spy).not.toHaveBeenCalled()
    expect(cancel).toHaveBeenCalledOnce()
  })
  it.each([{ status: 403, type: 'application/pdf' }, { status: 200, type: 'text/html' }])('cancels the body immediately on rejected status/type %o', async ({ status, type }) => {
    const cancel = vi.fn(), body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes) }, cancel })
    await expect(fetchSubmissionReport(link(), new AbortController().signal, async () => new Response(body, { status, headers: { 'Content-Type': type } }))).rejects.toThrow()
    expect(cancel).toHaveBeenCalledOnce()
  })
  it('bounds actual streaming bytes even without a trustworthy Content-Length', async () => {
    const cancel = vi.fn(), stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(SUBMISSION_REPORT_LIMIT + 1)) }, cancel })
    await expect(fetchSubmissionReport(link(), new AbortController().signal, async () => new Response(stream))).rejects.toThrow('25 MiB')
    expect(cancel).toHaveBeenCalledOnce()
  })
  it('cancels a pending reader when the student/context is left', async () => {
    const abort = new AbortController(), cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes) }, pull() { return new Promise(() => {}) }, cancel })
    const operation = fetchSubmissionReport(link(), abort.signal, async () => new Response(stream))
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); abort.abort()
    await expect(operation).rejects.toMatchObject({ name: 'AbortError' }); expect(cancel).toHaveBeenCalledOnce()
  })
  it('sends nothing after pre-cancellation and sanitizes network failures', async () => {
    const abort = new AbortController(); abort.abort(); const fetcher = vi.fn()
    await expect(fetchSubmissionReport(link(), abort.signal, fetcher)).rejects.toMatchObject({ name: 'AbortError' }); expect(fetcher).not.toHaveBeenCalled()
    await expect(fetchSubmissionReport(link(), new AbortController().signal, async () => { throw new Error('PRIVATE signed URL') })).rejects.toThrow('Check your connection')
  })
  it.each(['../../private.pdf', 'private\n.pdf', '<script>.pdf', 'report.exe', '', undefined])('uses a safe PDF download name for%j', (filename) => {
    expect(reportFilename(filename)).toBe('written-report.pdf')
  })
  it('preserves a safe PDF name supplied by the trusted mock/service model', () => { expect(reportFilename('Exam 3 - report.pdf')).toBe('Exam 3 - report.pdf') })
})

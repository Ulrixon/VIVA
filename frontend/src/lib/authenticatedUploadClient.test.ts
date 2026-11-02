import { describe, expect, it, vi } from 'vitest'
import { ApiClientError, createAuthenticatedApiClient } from './authenticatedApiClient'

describe('upload contract POST transport', () => {
  it('accepts exact200 for upload endpoints with a fresh bearer token and JSON body', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ uploadId: 'synthetic-upload' }))
    const tokens = vi.fn().mockResolvedValueOnce('first-token').mockResolvedValueOnce('second-token')
    const client = createAuthenticatedApiClient('https://api.example.test', tokens, fetcher)
    await expect(client.post200('/UploadUrl', { examId: '41' })).resolves.toEqual({ uploadId: 'synthetic-upload' })
    await client.post200('/CompleteUpload', { uploadId: 'synthetic-upload' })
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error',
      headers: { Authorization: 'Bearer first-token' }, body: '{"examId":"41"}' })
    expect(fetcher.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer second-token' })
  })
  it('preserves201-only exam creation and refuses201 for an upload snapshot', async () => {
    const client = createAuthenticatedApiClient('https://api.example.test', async () => 'token',
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status: 201 })))
    await expect(client.post('/UploadAssignment', {})).resolves.toEqual({})
    await expect(client.post200('/UploadUrl', {})).rejects.toBeInstanceOf(ApiClientError)
    const ok = createAuthenticatedApiClient('https://api.example.test', async () => 'token',
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({})))
    await expect(ok.post('/UploadAssignment', {})).rejects.toBeInstanceOf(ApiClientError)
  })
  it('retains path, cancellation and missing-session guards without sending a request', async () => {
    const fetcher = vi.fn<typeof fetch>()
    const client = createAuthenticatedApiClient('https://api.example.test', async () => null, fetcher)
    await expect(client.post200('https://storage.example.test', {})).rejects.toMatchObject({ status: 400 })
    await expect(client.post200('/UploadUrl', {})).rejects.toMatchObject({ status: 401 })
    const stop = new AbortController(); stop.abort()
    await expect(client.post200('/CompleteUpload', {}, stop.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })
})

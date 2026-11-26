import { describe, expect, it, vi } from 'vitest'
import { ApiClientError, createAuthenticatedApiClient } from './authenticatedApiClient'

const ORIGIN = 'https://api.example'
const TOKEN = 'synthetic.session-token'

function setup(body: unknown = []) {
  const token = vi.fn<() => Promise<string | null>>().mockResolvedValue(TOKEN)
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body))
  return { token, fetcher, api: createAuthenticatedApiClient(ORIGIN, token, fetcher) }
}

describe('authenticated GET transport', () => {
  it('sends a single authenticated JSON GET without cookies, cache, redirects or a body', async () => {
    const body = [{ exam_id: '9007199254740993' }]
    const { token, fetcher, api } = setup(body)
    const controller = new AbortController()
    expect(await api.get('/Exams', controller.signal)).toEqual(body)
    expect(token).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(`${ORIGIN}/Exams`, {
      method: 'GET', headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' },
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    expect(fetcher.mock.calls[0][1]).not.toHaveProperty('body')
  })

  it('asks for a fresh token on every request, including after an authentication rejection', async () => {
    const { token, fetcher, api } = setup()
    token.mockResolvedValueOnce('first.session').mockResolvedValueOnce('refreshed.session')
    fetcher.mockResolvedValueOnce(new Response('private response', { status: 401 }))
    await expect(api.get('/Exams')).rejects.toMatchObject({ status: 401 })
    await expect(api.get('/Exams')).resolves.toEqual([])
    expect(token).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls.map(([, init]) => init?.headers)).toEqual([
      { Authorization: 'Bearer first.session', Accept: 'application/json' },
      { Authorization: 'Bearer refreshed.session', Accept: 'application/json' },
    ])
  })

  it.each(['https://api.example', 'https://api.example/', 'https://api.example:8443',
    'http://localhost:8787', 'http://127.0.0.1:8787', 'http://localhost/'])('accepts a safe origin %s', async (origin) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(null))
    const api = createAuthenticatedApiClient(origin, async () => TOKEN, fetcher)
    await expect(api.get('/Exams')).resolves.toBeNull()
    expect(fetcher.mock.calls[0][0]).toBe(`${new URL(origin).origin}/Exams`)
  })

  it.each(['', ' api.example', 'https://api.example ', 'https://api.example\n', 'https://api.example\u0001',
    'https:\\api.example', 'https://api.example\\', 'http://api.example', 'ftp://api.example',
    '//api.example', 'https://@api.example', 'https://user@api.example', 'https://user:password@api.example',
    'https://api.example/path', 'https://api.example/.', 'https://api.example//',
    'https://api.example?', 'https://api.example#', 'https://api.example?token=private',
    'http://127.1', 'http://2130706433', 'http://0x7f000001', 'http://[::1]', 'https://api.example:99999',
  ])('rejects an unsafe origin without authentication or network calls: %s', (origin) => {
    const token = vi.fn<() => Promise<string | null>>()
    const fetcher = vi.fn<typeof fetch>()
    expect(() => createAuthenticatedApiClient(origin, token, fetcher)).toThrow(ApiClientError)
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each(['/Exams', '/exams/123/settings', '/safe-route_2', '/exams/', '/'])('accepts a fixed same-origin route %s', async (path) => {
    const { api, fetcher } = setup()
    await api.get(path)
    expect(fetcher.mock.calls[0][0]).toBe(`${ORIGIN}${path}`)
  })

  it.each(['', 'Exams', 'https://evil.example/Exams', '//evil.example', '/\\evil.example', '/exams\\1',
    '/Exams?token=private', '/Exams?', '/Exams#private', '/Exams#', '/Exams\n', '/Exams\u0000',
    '/exams/../Exams', '/./Exams', '/exams//1', '/%2f%2fevil.example', '/exams/%2e%2e/Exams',
    '/exams/%252e%252e/Exams', '/Exams%0d%0aAuthorization', '/exams name', '/exams/ä',
  ])('rejects unsafe paths before looking up a token: %s', async (path) => {
    const { api, token, fetcher } = setup()
    await expect(api.get(path)).rejects.toMatchObject({ name: 'ApiClientError', status: 400 })
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('adds plain query parameters without percent encoding', async () => {
    const { api, fetcher } = setup()
    await api.get('/exams', undefined, { course_id: '9007199254740993' })
    expect(fetcher.mock.calls[0][0]).toBe(`${ORIGIN}/exams?course_id=9007199254740993`)
    await api.get('/exams', undefined, {})
    expect(fetcher.mock.calls[1][0]).toBe(`${ORIGIN}/exams`)
  })

  it.each<Record<string, string>>([
    { course_id: '1&token=private' }, { course_id: '1#x' }, { course_id: '' }, { course_id: '1 2' }, { course_id: '%2e' },
    { 'Course-ID': '1' }, { 'course_id&x': '1' }, { course_id: 1 as unknown as string },
  ])('rejects unsafe query parameters before looking up a token: %j', async (query) => {
    const { api, token, fetcher } = setup()
    await expect(api.get('/exams', undefined, query)).rejects.toMatchObject({ name: 'ApiClientError', status: 400 })
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([null, '', ' ', ' leading', 'trailing ', 'token\n', 'token\r\nX-Header: private',
    'token\u0000', 'token\u007f', 'token\u0085', 'token\u00a0', 'token:header', 'bad=token'])('rejects an invalid session without network calls: %j', async (value) => {
    const { api, token, fetcher } = setup()
    token.mockResolvedValue(value)
    await expect(api.get('/Exams')).rejects.toMatchObject({ status: 401 })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sanitizes token lookup errors and does not send a request', async () => {
    const { api, token, fetcher } = setup()
    token.mockRejectedValue(new Error('PRIVATE access token'))
    await expect(api.get('/Exams')).rejects.toMatchObject({ status: 503, message: 'Your session could not be verified. Try signing in again.' })
    expect(token).toHaveBeenCalledTimes(1)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('cancels before asking for a token', async () => {
    const { api, token, fetcher } = setup()
    const controller = new AbortController()
    controller.abort('PRIVATE abort reason')
    await expect(api.get('/Exams', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('cancels while waiting for a token without sending a request', async () => {
    const { api, token, fetcher } = setup()
    const controller = new AbortController()
    token.mockImplementation(async () => { controller.abort(); return TOKEN })
    await expect(api.get('/Exams', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('cancels a failed token lookup instead of displaying a session error', async () => {
    const { api, token, fetcher } = setup()
    const controller = new AbortController()
    token.mockImplementation(async () => { controller.abort(); throw new Error('PRIVATE session error') })
    await expect(api.get('/Exams', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('propagates cancellation rather than a fetch error, without retrying', async () => {
    const { api, fetcher } = setup()
    const controller = new AbortController()
    fetcher.mockImplementation(async () => { controller.abort(); throw new Error('PRIVATE transport error') })
    await expect(api.get('/Exams', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects a late response after cancellation even if the fetch implementation ignores AbortSignal', async () => {
    const { api, fetcher } = setup()
    const controller = new AbortController()
    fetcher.mockImplementation(async () => { controller.abort(); return Response.json([]) })
    await expect(api.get('/Exams', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('cancels during response decoding (decoding rejects: %s)', async (rejects) => {
    const { api, fetcher } = setup()
    const controller = new AbortController()
    const response = Response.json([])
    vi.spyOn(response, 'json').mockImplementation(async () => {
      controller.abort()
      if (rejects) throw new Error('PRIVATE decoding error')
      return []
    })
    fetcher.mockResolvedValue(response)
    await expect(api.get('/Exams', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it.each([201, 202, 204, 206, 301, 302, 304, 400, 401, 403, 404, 408, 409, 422, 429, 500, 502, 503])('sanitizes status %s without reading the error body or retrying', async (status) => {
    const { api, fetcher } = setup()
    const response = new Response([204, 304].includes(status) ? null : 'PRIVATE token and student information', { status })
    const json = vi.spyOn(response, 'json')
    fetcher.mockResolvedValue(response)
    try {
      await api.get('/Exams')
      expect.fail('Expected a safe API error')
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError)
      expect(error).toMatchObject({ status })
      expect((error as Error).message).not.toContain('PRIVATE')
      expect((error as Error).message).not.toContain(TOKEN)
    }
    expect(json).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([
    [401, 'Your session has expired or your account is inactive. Sign in again.'],
    [403, 'You do not have permission to access this information.'],
    [404, 'This API endpoint is not ready. Ask the project maintainer.'],
  ] as const)('provides safe actionable feedback for %s', async (status, message) => {
    const { api, fetcher } = setup()
    fetcher.mockResolvedValue(new Response('PRIVATE body', { status }))
    await expect(api.get('/Exams')).rejects.toMatchObject({ status, message })
  })

  it('sanitizes a network or redirect failure without retrying', async () => {
    const { api, fetcher } = setup()
    fetcher.mockRejectedValue(new Error('PRIVATE redirected Authorization header'))
    await expect(api.get('/Exams')).rejects.toMatchObject({ status: 503, message: 'The API service is unavailable. Try loading again later.' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed JSON with a safe error rather than returning an empty list', async () => {
    const { api, fetcher } = setup()
    fetcher.mockResolvedValue(new Response('PRIVATE invalid JSON', { status: 200 }))
    await expect(api.get('/Exams')).rejects.toMatchObject({ status: 503, message: 'The API response could not be verified. Try loading again later.' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

describe('authenticated POST transport', () => {
  const body = { course_id: '2', title: 'Synthetic exam' }

  it('sends one JSON POST with a fresh bearer token and no cookies, cache or redirects', async () => {
    const created = { exam_id: '7' }
    const { token, fetcher, api } = setup()
    fetcher.mockResolvedValue(Response.json(created, { status: 201 }))
    const controller = new AbortController()
    expect(await api.post('/UploadAssignment', body, controller.signal)).toEqual(created)
    expect(token).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(`${ORIGIN}/UploadAssignment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
  })

  it('requires 201 Created; a 200 or 202 is not proof the record was stored', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValueOnce(Response.json({}, { status: 200 }))
    await expect(api.post('/UploadAssignment', body)).rejects.toMatchObject({ status: 200 })
    fetcher.mockResolvedValueOnce(new Response(null, { status: 202 }))
    await expect(api.post('/UploadAssignment', body)).rejects.toMatchObject({ status: 202 })
  })

  it.each([
    [403, 'You do not have permission to make this change.'],
    [409, 'This change conflicts with newer data. Reload and try again.'],
    [422, 'The server rejected some of the submitted fields. Check the form and try again.'],
    [400, 'The change was not saved. Try again later.'],
  ] as const)('gives write-specific feedback for %s without echoing the body', async (status, message) => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValue(new Response('PRIVATE detail', { status }))
    await expect(api.post('/UploadAssignment', body)).rejects.toMatchObject({ status, message })
  })

  it.each([
    ['a network failure', () => Promise.reject(new TypeError('PRIVATE'))],
    ['a server error', () => Promise.resolve(new Response('PRIVATE', { status: 502 }))],
    ['an unreadable 201 body', () => Promise.resolve(new Response('not json', { status: 201 }))],
  ])('treats %s as an unknown result and never retries the write', async (_name, outcome) => {
    const { fetcher, api } = setup()
    fetcher.mockImplementation(outcome)
    await expect(api.post('/UploadAssignment', body)).rejects.toMatchObject({ message: expect.stringContaining('The save result is unknown') })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not ask for a token or send anything when the body cannot be serialized', async () => {
    const { token, fetcher, api } = setup()
    await expect(api.post('/UploadAssignment', { id: 1n })).rejects.toThrow(TypeError)
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('requires a session before writing', async () => {
    const { token, fetcher, api } = setup()
    token.mockResolvedValue(null)
    await expect(api.post('/UploadAssignment', body)).rejects.toMatchObject({ status: 401, message: 'Sign in before saving this information.' })
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('authenticated PUT transport', () => {
  const body = { exam_id: '7', expected_updated_at: '2026-10-21T12:00:00Z', title: 'Synthetic exam' }

  it('sends one JSON PUT with a fresh bearer token and requires 200 with the stored record', async () => {
    const updated = { exam_id: '7' }
    const { token, fetcher, api } = setup()
    fetcher.mockResolvedValue(Response.json(updated, { status: 200 }))
    const controller = new AbortController()
    expect(await api.put('/UpdateAssignment', body, controller.signal)).toEqual(updated)
    expect(token).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(`${ORIGIN}/UpdateAssignment`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
  })

  it('treats 201, 202 and 204 as not proof of a completed update', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValueOnce(Response.json({}, { status: 201 }))
    await expect(api.put('/UpdateAssignment', body)).rejects.toMatchObject({ status: 201 })
    fetcher.mockResolvedValueOnce(new Response(null, { status: 202 }))
    await expect(api.put('/UpdateAssignment', body)).rejects.toMatchObject({ status: 202 })
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(api.put('/UpdateAssignment', body)).rejects.toMatchObject({ status: 204 })
  })

  it('gives write feedback for a conflict and an unknown result for a server error, without retrying', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValueOnce(new Response('PRIVATE detail', { status: 409 }))
    await expect(api.put('/UpdateAssignment', body)).rejects.toMatchObject({ status: 409, message: 'This change conflicts with newer data. Reload and try again.' })
    fetcher.mockResolvedValueOnce(new Response('PRIVATE', { status: 503 }))
    await expect(api.put('/UpdateAssignment', body)).rejects.toMatchObject({ message: expect.stringContaining('The save result is unknown') })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('keeps only a plain contract code from a 4xx body when the caller opts in', async () => {
    const { api, fetcher } = setup()
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'PRIVATE detail', code: 'account_not_found' }), { status: 404 }))
    await expect(api.putCoded('/UpdateCourseStaff', {})).rejects.toMatchObject({ status: 404, code: 'account_not_found' })
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'PRIVATE <b>' }), { status: 409 }))
    const error = await api.postCoded('/Courses', {}).catch((failure: unknown) => failure)
    expect(error).toMatchObject({ status: 409 })
    expect((error as ApiClientError).code).toBeUndefined()
    expect((error as Error).message).not.toContain('PRIVATE')
    const server = new Response(JSON.stringify({ code: 'boom' }), { status: 500 })
    const json = vi.spyOn(server, 'json')
    fetcher.mockResolvedValueOnce(server)
    await expect(api.putCoded('/UpdateCourseStaff', {})).rejects.toMatchObject({ status: 500 })
    expect(json).not.toHaveBeenCalled()
  })
})

describe('authenticated CSV download (task 15.3)', () => {
  const csv = (text: string | Blob, type = 'text/csv; charset=utf-8', status = 200) =>
    new Response(text, { status, headers: { 'Content-Type': type } })

  it('asks for CSV and returns the exact bytes, byte order mark included', async () => {
    const { fetcher, api } = setup()
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Student,Email\n')])
    fetcher.mockResolvedValueOnce(csv(new Blob([bytes])))
    const file = await api.getCsv('/ExportGrades', undefined, { exam_id: '7', format: 'comments' })
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes)
    expect(file.type).toBe('text/csv;charset=utf-8')
    expect(fetcher).toHaveBeenCalledWith(`${ORIGIN}/ExportGrades?exam_id=7&format=comments`, expect.objectContaining({
      method: 'GET', headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'text/csv' }, credentials: 'omit', cache: 'no-store',
    }))
  })

  it('refuses a reply that is not CSV, and passes on the status of a refusal', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValueOnce(csv('<html>', 'text/html'))
    await expect(api.getCsv('/ExportGrades')).rejects.toMatchObject({ status: 503 })
    fetcher.mockResolvedValueOnce(Response.json({ code: 'grades_not_approved' }, { status: 409 }))
    await expect(api.getCsv('/ExportGrades')).rejects.toMatchObject({ status: 409 })
  })
})

import { describe, expect, it, vi } from 'vitest'
import { createStudentListApi, StudentListApiError, studentListRejectedRows } from './studentListApi'
import { parseStudentListCsv } from './studentListCsv'
import type { StudentListPreview, StudentListUploadResult } from './studentListTypes'

const examId = '9007199254740993'
const preview = () => parseStudentListCsv('email,full_name,sis_user_id\npreview.a@vt.edu,Synthetic Student A,001\n\npreview.b@vt.edu,Synthetic Student B,002\n')
const result = (): StudentListUploadResult => ({
  exam_id: examId,
  revision: 'opaque-revision-1',
  roster: [
    { email: 'preview.existing@vt.edu', full_name: null, status: 'active' },
    { email: 'preview.a@vt.edu', full_name: 'Synthetic Student A', status: 'active' },
    { email: 'preview.b@vt.edu', full_name: null, status: 'invited' },
  ],
  added: 1, invited: 1, skipped: 0,
  rejected: [],
})

function setup(response: () => Response = () => Response.json(result(), { status: 200 })) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response())
  const getToken = vi.fn().mockResolvedValue('test-session-token')
  return { fetcher, getToken, api: createStudentListApi('https://api.example.test', getToken, fetcher) }
}

describe('reviewed student-list API request boundary', () => {
  it('sends one canonical authenticated JSON POST with BIGINT strings and no cookies or redirects', async () => {
    const { api, fetcher, getToken } = setup()
    const controller = new AbortController()
    await expect(api.upload(examId, preview(), controller.signal)).resolves.toEqual(result())
    expect(getToken).toHaveBeenCalledOnce()
    expect(fetcher).toHaveBeenCalledOnce()
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://api.example.test/UploadStudentList')
    expect(init).toMatchObject({
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { Authorization: 'Bearer test-session-token', 'Content-Type': 'application/json' },
    })
    expect(JSON.parse(init!.body as string)).toEqual({
      exam_id: examId,
      students: [
        { email: 'preview.a@vt.edu', full_name: 'Synthetic Student A', sis_user_id: '001' },
        { email: 'preview.b@vt.edu', full_name: 'Synthetic Student B', sis_user_id: '002' },
      ],
    })
    expect(init!.body).not.toContain('rowNumber')
    expect(init!.body).not.toContain('fileName')
  })

  it('checks the session for every request rather than caching a token', async () => {
    const { api, getToken, fetcher } = setup()
    getToken.mockResolvedValueOnce('first-token').mockResolvedValueOnce('refreshed-token')
    await api.upload(examId, preview())
    await api.upload(examId, preview())
    expect(getToken).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[1][1]?.headers).toEqual({ Authorization: 'Bearer refreshed-token', 'Content-Type': 'application/json' })
  })

  it.each(['https://api.example.test', 'https://api.example.test/', 'http://localhost:8787', 'http://127.0.0.1:8787/'])('allows the explicit safe origin %s', (origin) => {
    expect(() => createStudentListApi(origin, async () => null, vi.fn())).not.toThrow()
  })

  it.each([
    '', 'not-a-url', 'file:///tmp/', 'http://api.example.test', 'http://localhost.example.test',
    'http://[::1]:8787', 'https://user:password@api.example.test', 'https://@api.example.test',
    'https://api.example.test/path', 'https://api.example.test/path/..',
    'https://api.example.test?token=private', 'https://api.example.test?', 'https://api.example.test#',
    'http://127.1:8787', 'http://2130706433:8787', 'http://0x7f000001:8787', 'https://api.example.test\\path',
    'https://api%2eexample.test',
  ])('rejects an unsafe/non-origin URL before authentication or networking: %s', (origin) => {
    const getToken = vi.fn()
    const fetcher = vi.fn()
    expect(() => createStudentListApi(origin, getToken, fetcher)).toThrow(/HTTPS API origin/)
    expect(getToken).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each(['0', '01', '-1', '9223372036854775808', '1/UploadStudentList'])('rejects an invalid exam ID without authentication/networking: %s', async (id) => {
    const { api, getToken, fetcher } = setup()
    await expect(api.upload(id, preview())).rejects.toMatchObject({ status: 422, outcome: 'rejected' })
    expect(getToken).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([
    (value: StudentListPreview) => { value.errors.push('File invalid') },
    (value: StudentListPreview) => { value.rows[0].errors.push('Row invalid') },
    (value: StudentListPreview) => { value.rows = [] },
    (value: StudentListPreview) => { value.rows[0].student.email = 'outside@example.test' },
    (value: StudentListPreview) => { value.rows[1].student.email = value.rows[0].student.email },
    (value: StudentListPreview) => { value.rows[0].student.full_name = 'x'.repeat(256) },
    (value: StudentListPreview) => { value.rows[0].rowNumber = 1 },
  ])('revalidates a mutable preview before any external calls', async (mutate) => {
    const { api, getToken, fetcher } = setup()
    const value = preview()
    mutate(value)
    await expect(api.upload(examId, value)).rejects.toMatchObject({ status: 422, outcome: 'rejected' })
    expect(getToken).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('captures normalized payload before awaiting token refresh', async () => {
    const { api, getToken, fetcher } = setup()
    const value = preview()
    getToken.mockImplementation(async () => {
      value.rows[0].student.email = 'changed@vt.edu'
      value.rows[0].rowNumber = 99
      return 'session'
    })
    await api.upload(examId, value)
    expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string).students[0].email).toBe('preview.a@vt.edu')
  })

  it.each([null, '', ' ', 'invalid\ntoken'])('rejects a missing/unsafe session without a request: %s', async (token) => {
    const { api, getToken, fetcher } = setup()
    getToken.mockResolvedValue(token)
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sanitizes a session-provider failure before sending', async () => {
    const { api, getToken, fetcher } = setup()
    getToken.mockRejectedValue(new Error('private session details'))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('distinguishes pre-send cancellation from an uncertain aborted write', async () => {
    const { api, fetcher, getToken } = setup()
    const cancelled = new AbortController()
    cancelled.abort()
    await expect(api.upload(examId, preview(), cancelled.signal)).rejects.toMatchObject({ status: 0, outcome: 'rejected' })
    expect(getToken).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()

    const pending = new AbortController()
    fetcher.mockImplementation(async () => {
      pending.abort()
      throw new DOMException('private request detail', 'AbortError')
    })
    await expect(api.upload(examId, preview(), pending.signal)).rejects.toMatchObject({ status: 0, outcome: 'unknown' })
    expect(fetcher).toHaveBeenCalledOnce()
  })
})

describe('sanitized failures and no automatic retries', () => {
  it.each([401, 403, 404, 422])('represents declared rejection HTTP %i without exposing the body', async (status) => {
    const { api, fetcher } = setup(() => Response.json({ detail: 'PRIVATE token/email/database detail' }, { status }))
    const failure = await api.upload(examId, preview()).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(StudentListApiError)
    expect(failure).toMatchObject({ status, outcome: 'rejected', rowErrors: [] })
    expect((failure as Error).message).not.toContain('PRIVATE')
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('does not mistake POST schema rejection for PUT row errors or trust server text', async () => {
    const { api } = setup(() => Response.json({ errors: [
      { row_number: 2, code: 'invalid_email', message: 'PRIVATE student detail' },
      { row_number: 4, code: 'ineligible_student' },
      { row_number: 2, code: 'invalid_email' },
      { row_number: 3, code: 'duplicate_email' },
      { row_number: 999, code: 'invalid_email' },
      { row_number: 4, code: 'unrecognized_private_error' },
    ] }, { status: 422 }))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({
      outcome: 'rejected',
      rowErrors: [],
    })
  })

  it('does not trust raw/malformed validation messages or unrecognized codes', async () => {
    const { api } = setup(() => Response.json({ errors: [
      { row_number: '2', code: 'invalid_email' },
      { row_number: 2.5, code: 'invalid_email' },
      { row_number: 2, code: '__proto__', message: 'PRIVATE' },
    ] }, { status: 422 }))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ rowErrors: [] })
  })

  it.each([408, 409, 500, 502, 503, 504, 201, 202, 206, 302, 400, 429])('treats HTTP %i as uncertain, not a confirmed no-write rejection', async (status) => {
    const { api, fetcher } = setup(() => new Response('PRIVATE', { status }))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ status, outcome: 'unknown' })
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('handles network failures without retrying or exposing internal messages', async () => {
    const { api, fetcher } = setup()
    fetcher.mockRejectedValue(new Error('PRIVATE credentials'))
    const failure = await api.upload(examId, preview()).catch((error: unknown) => error)
    expect(failure).toMatchObject({ outcome: 'unknown' })
    expect((failure as Error).message).toContain('Reload the roster before retrying')
    expect((failure as Error).message).not.toContain('PRIVATE')
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('rejects an injected fetcher’s followed redirect even if its final response looks successful', async () => {
    const { api } = setup(() => {
      const response = Response.json(result())
      Object.defineProperty(response, 'redirected', { value: true })
      return response
    })
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
  })

  it('treats unreadable success JSON as uncertain', async () => {
    const { api } = setup(() => new Response('not JSON'))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
  })
})

describe('canonical partial-save result validation', () => {
  it.each([
    { exam_id: '1' }, { exam_id: Number(examId) }, { added: -1 }, { added: '1' },
    { added: 2 }, { skipped: 1 }, { invited: 0 }, { skipped: Number.MAX_SAFE_INTEGER + 1 },
    { roster: [] }, { rejected: ['private rejected row'] }, { revision: null }, { revision: '' },
  ])('does not claim success for malformed/partial result %j', async (change) => {
    const { api } = setup(() => Response.json({ ...result(), ...change }))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
  })

  it.each([
    { email: 'PREVIEW.A@vt.edu', status: 'active' },
    { email: ' preview.a@vt.edu', status: 'active' },
    { email: 'preview.a@example.test', status: 'active' },
    { email: 'preview.a@vt.edu', status: 'removed' },
    { email: 'preview.a@vt.edu', status: 'active', full_name: 'x'.repeat(256) },
    { email: 'preview.a@vt.edu', status: 'active', full_name: '\ud800' },
    { email: 'preview.a@vt.edu', status: 'active', sis_user_id: 'x'.repeat(65) },
    { email: 'preview.a@vt.edu', status: 'active', account_role: 'admin' },
    { email: 'preview.a@vt.edu', status: 'invited', full_name: 'Not an invite profile' },
  ])('rejects noncanonical/unsafe roster entry %j', async (entry) => {
    const current = result()
    const { api } = setup(() => Response.json({ ...current, roster: [current.roster[0], entry, current.roster[2]] }))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
  })

  it('rejects duplicate canonical emails, missing imported emails, and incompatible counts', async () => {
    for (const changed of [
      { ...result(), roster: [...result().roster, result().roster[1]] },
      { ...result(), roster: result().roster.slice(1, 2) },
      { ...result(), added: 2, invited: 0 },
      { ...result(), added: 0, invited: 2 },
    ]) {
      const { api } = setup(() => Response.json(changed))
      await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
    }
  })

  it('allows confirmed skipped existing entries and Unicode names without changing caller state', async () => {
    const current = result()
    current.roster[1].full_name = 'Synthetic 学生 🙂'
    current.added = 0
    current.skipped = 1
    const value = preview()
    const before = structuredClone(value)
    const { api } = setup(() => Response.json(current))
    await expect(api.upload(examId, value)).resolves.toEqual(current)
    expect(value).toEqual(before)
  })

  it('uses PostgreSQL character-count limits for supplementary Unicode text', async () => {
    const current = result()
    current.roster[1].full_name = '🙂'.repeat(255)
    const { api } = setup(() => Response.json(current))
    await expect(api.upload(examId, preview())).resolves.toEqual(current)
    current.roster[1].full_name += '🙂'
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
  })

  it.each([null, '', ' Synthetic ', 'Synthetic\nStudent'])('accepts backend profile name %j without inventing trim/required-name rules', async (full_name) => {
    const current = result()
    current.roster[1].full_name = full_name
    const { api } = setup(() => Response.json(current))
    await expect(api.upload(examId, preview())).resolves.toEqual(current)
  })

  it('accepts a mixed partial200 and maps zero-based indices to physical lines including blank lines', async () => {
    const current = result()
    current.roster = current.roster.filter((entry) => entry.email !== 'preview.b@vt.edu')
    current.invited = 0
    current.rejected = [{ index: 1, code: 'ineligible_student' }]
    const { api } = setup(() => Response.json(current))
    const response = await api.upload(examId, preview())
    expect(response).toEqual(current)
    expect(studentListRejectedRows(response, preview())).toEqual([
      { rowNumber: 4, message: 'This student cannot be added to the exam roster.' },
    ])
  })

  it('accepts all-rejected200 with zero counters and an unchanged existing roster', async () => {
    const current = result()
    current.roster = [current.roster[0]]
    current.added = 0; current.invited = 0
    current.rejected = [{ index: 0, code: 'ineligible_student' }, { index: 1, code: 'invalid_email' }]
    const { api } = setup(() => Response.json(current))
    await expect(api.upload(examId, preview())).resolves.toEqual(current)
  })

  it('does not require a rejected email to be absent from the pre-existing roster', async () => {
    const current = result()
    current.added = 0
    current.rejected = [{ index: 0, code: 'ineligible_student' }]
    const { api } = setup(() => Response.json(current))
    await expect(api.upload(examId, preview())).resolves.toEqual(current)
  })

  it.each([
    [{ index: -1, code: 'invalid_email' }], [{ index: 2, code: 'invalid_email' }],
    [{ index: 0.5, code: 'invalid_email' }], [{ index: '0', code: 'invalid_email' }],
    [{ index: 0, code: 'conflicting_entry' }], [{ index: 0, code: '__proto__' }],
    [{ index: 0, code: 'invalid_email' }, { index: 0, code: 'ineligible_student' }],
    [{ index: 0, code: 'invalid_email', message: 'PRIVATE' }],
  ].map((rejected) => ({ rejected })))('treats malformed rejection rows as uncertain: %j', async ({ rejected }) => {
    const current = result()
    const { api } = setup(() => Response.json({ ...current, added: 0, rejected }))
    await expect(api.upload(examId, preview())).rejects.toMatchObject({ outcome: 'unknown' })
  })
})

describe('authoritative roster loading', () => {
  function snapshot() { const { exam_id, revision, roster } = result(); return { exam_id, revision, roster } }
  it('uses exact case/query string, fresh auth, no cookies/redirects/cache, and the supplied abort signal', async () => {
    const { api, fetcher, getToken } = setup(() => Response.json(snapshot()))
    const controller = new AbortController()
    getToken.mockResolvedValueOnce('first-read').mockResolvedValueOnce('second-read')
    await expect(api.load(examId, controller.signal)).resolves.toEqual(snapshot())
    await api.load(examId)
    expect(fetcher.mock.calls[0]).toEqual(['https://api.example.test/StudentList?exam_id=9007199254740993', {
      method: 'GET', headers: { Authorization: 'Bearer first-read' }, signal: controller.signal,
      credentials: 'omit', redirect: 'error', cache: 'no-store',
    }])
    expect(fetcher.mock.calls[1][1]?.headers).toEqual({ Authorization: 'Bearer second-read' })
    expect(getToken).toHaveBeenCalledTimes(2)
  })
  it('does not apply local CSV dot-atom restrictions or a1000-entry upload cap to server roster reads', async () => {
    const value = snapshot()
    value.roster = Array.from({ length: 1001 }, (_, i) => ({ email: `synthetic..${i}@vt.edu`, full_name: null, status: 'active' as const }))
    const { api } = setup(() => Response.json(value))
    await expect(api.load(examId)).resolves.toEqual(value)
  })
  it.each([401, 403, 404, 422, 500, 503, 201, 302])('sanitizes GET%i and performs no retries', async (status) => {
    const { api, fetcher } = setup(() => Response.json({ detail: 'PRIVATE' }, { status }))
    const failure = await api.load(examId).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(StudentListApiError)
    expect((failure as Error).message).not.toContain('PRIVATE')
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it.each(['0', '01', '-1', '9223372036854775808'])('rejects invalid GET exam%s before auth', async (id) => {
    const { api, getToken, fetcher } = setup()
    await expect(api.load(id)).rejects.toMatchObject({ status: 422 })
    expect(getToken).not.toHaveBeenCalled(); expect(fetcher).not.toHaveBeenCalled()
  })
  it('propagates read cancellation before/after auth and after fetch without creating an unknown-write error', async () => {
    const { api, getToken, fetcher } = setup(() => Response.json(snapshot()))
    const controller = new AbortController(); controller.abort()
    await expect(api.load(examId, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(getToken).not.toHaveBeenCalled()
    const pending = new AbortController()
    getToken.mockImplementation(async () => { pending.abort(); return 'session' })
    await expect(api.load(examId, pending.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
    const sent = new AbortController()
    getToken.mockResolvedValue('session')
    fetcher.mockImplementation(async () => { sent.abort(); return Response.json(snapshot()) })
    await expect(api.load(examId, sent.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('rejects wrong identity, absent revision/nullability, malformed JSON and redirects', async () => {
    for (const value of [
      { ...snapshot(), exam_id: '2' }, { ...snapshot(), revision: '' },
      { ...snapshot(), roster: [{ email: 'synthetic@vt.edu', status: 'active' }] },
      { ...snapshot(), added: 0 },
    ]) {
      const { api } = setup(() => Response.json(value))
      await expect(api.load(examId)).rejects.toBeInstanceOf(StudentListApiError)
    }
    const bad = setup(() => new Response('PRIVATE invalid JSON'))
    await expect(bad.api.load(examId)).rejects.toBeInstanceOf(StudentListApiError)
    const redirected = setup(() => {
      const response = Response.json(snapshot())
      Object.defineProperty(response, 'redirected', { value: true }); return response
    })
    await expect(redirected.api.load(examId)).rejects.toBeInstanceOf(StudentListApiError)
  })
  it('sanitizes a failed GET fetch and never automatically retries', async () => {
    const { api, fetcher } = setup()
    fetcher.mockRejectedValue(new Error('PRIVATE credentials/database detail'))
    const failure = await api.load(examId).catch((error: unknown) => error)
    expect(failure).toMatchObject({ status: 0, outcome: 'rejected' })
    expect((failure as Error).message).not.toContain('PRIVATE')
    expect(fetcher).toHaveBeenCalledOnce()
  })
})

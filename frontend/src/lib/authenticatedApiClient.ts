export class ApiClientError extends Error {
  readonly status: number
  /** The API's contract code (e.g. account_not_found), when the error body had one. */
  readonly code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    if (code !== undefined) this.code = code
  }
}

// Only a plain contract code is kept; the error's detail text is never shown.
async function errorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json()
    const code = body !== null && typeof body === 'object' ? (body as { code?: unknown }).code : undefined
    return typeof code === 'string' && /^[a-z_]{1,64}$/.test(code) ? code : undefined
  } catch {
    return undefined
  }
}

/** Query parameters with plain names and values, e.g. { course_id: '12' }. */
export type ApiQuery = Readonly<Record<string, string>>

export interface AuthenticatedApiClient {
  get(path: string, signal?: AbortSignal, query?: ApiQuery): Promise<unknown>
  /** Requires 201 Created. */
  post(path: string, body: unknown, signal?: AbortSignal): Promise<unknown>
  /** Requires 200 OK with the stored record. */
  put(path: string, body: unknown, signal?: AbortSignal): Promise<unknown>
}

/** Upload contract endpoints return 200 for POST, unlike exam creation. */
export interface AuthenticatedUploadClient extends AuthenticatedApiClient {
  post200(path: string, body: unknown, signal?: AbortSignal): Promise<unknown>
  /** Like post and put, but a 4xx error keeps the body's contract code (ApiClientError.code). */
  postCoded(path: string, body: unknown, signal?: AbortSignal): Promise<unknown>
  putCoded(path: string, body: unknown, signal?: AbortSignal): Promise<unknown>
}

/** A file download, such as the grade export CSV (task 15.3). */
export interface AuthenticatedFileClient {
  /** GET that must answer 200 with Content-Type text/csv; returns the exact bytes. */
  getCsv(path: string, signal?: AbortSignal, query?: ApiQuery): Promise<Blob>
}

const UNAVAILABLE = 'The API service is unavailable. Try loading again later.'
// A write that may have reached the server must not be presented as failed.
const WRITE_UNKNOWN = 'The save result is unknown. Your form is kept; check whether it was saved before submitting again.'

function apiOrigin(baseUrl: string): string {
  try {
    // Validate the original spelling too: URL parsing otherwise normalizes
    // whitespace, backslashes, dot paths and abbreviated loopback addresses.
    const match = typeof baseUrl === 'string' && /^(https?):\/\/([^/?#\\\s]+)\/?$/i.exec(baseUrl)
    if (!match || match[0] !== baseUrl || /[\p{Cc}\s]/u.test(baseUrl) || match[2].includes('@')) {
      throw new Error('Invalid origin')
    }
    const base = new URL(baseUrl)
    if (base.username || base.password || base.search || base.hash || base.pathname !== '/' ||
      (base.protocol !== 'https:' && !(base.protocol === 'http:' &&
        /^(localhost|127\.0\.0\.1)(:[0-9]+)?$/i.test(match[2])))) {
      throw new Error('Invalid origin')
    }
    return base.origin
  } catch {
    throw new ApiClientError(503, 'The API is not configured. Ask the project maintainer.')
  }
}

function endpointPath(path: string): string {
  // Deliberately accept only fixed, same-origin route segments. Query strings,
  // percent encoding, dot traversal and protocol-relative URLs are not routes.
  const match = typeof path === 'string' && /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/.exec(path)
  if (!match || match[0] !== path) {
    throw new ApiClientError(400, 'Use a valid API endpoint path.')
  }
  return path
}

// Query values stay as plain as route segments, so nothing needs percent encoding.
function queryString(query?: ApiQuery): string {
  const entries = Object.entries(query ?? {})
  if (entries.some(([name, value]) => !/^[a-z_]+$/.test(name) || typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value))) {
    throw new ApiClientError(400, 'Use a valid API endpoint path.')
  }
  return entries.length ? `?${entries.map(([name, value]) => `${name}=${value}`).join('&')}` : ''
}

function checkCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError')
}

function responseMessage(status: number, write: boolean): string {
  switch (status) {
    case 401: return 'Your session has expired or your account is inactive. Sign in again.'
    case 403: return write ? 'You do not have permission to make this change.' : 'You do not have permission to access this information.'
    case 404: return 'This API endpoint is not ready. Ask the project maintainer.'
    case 409: if (write) return 'This change conflicts with newer data. Reload and try again.'; break
    case 422: if (write) return 'The server rejected some of the submitted fields. Check the form and try again.'; break
    case 429: return 'Too many requests. Wait a moment before loading again.'
  }
  if (write && status >= 500) return WRITE_UNKNOWN
  return write ? 'The change was not saved. Try again later.' : UNAVAILABLE
}

/** JSON transport: fresh caller-owned tokens, no stored credentials or retries. */
export function createAuthenticatedApiClient(
  baseUrl: string,
  getAccessToken: () => Promise<string | null>,
  fetcher: typeof fetch = fetch,
): AuthenticatedUploadClient & AuthenticatedFileClient {
  const origin = apiOrigin(baseUrl)

  async function send(method: 'GET' | 'POST' | 'PUT', path: string, body: unknown, signal?: AbortSignal, query?: ApiQuery,
    successStatus = method === 'POST' ? 201 : 200, readErrorCode = false, csv = false): Promise<unknown> {
    const write = method !== 'GET'
    const endpoint = endpointPath(path) + queryString(query)
    // Serialize before any token lookup so an unserializable body sends nothing.
    const payload = write ? JSON.stringify(body) : undefined
    checkCancellation(signal)
    let token: string | null
    try {
      token = await getAccessToken()
    } catch {
      checkCancellation(signal)
      throw new ApiClientError(503, 'Your session could not be verified. Try signing in again.')
    }
    checkCancellation(signal)
    // RFC 6750 bearer syntax. Do not trim or accept header/control characters.
    const bearer = typeof token === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.exec(token)
    if (!bearer || bearer[0] !== token) {
      throw new ApiClientError(401, write ? 'Sign in before saving this information.' : 'Sign in before loading this information.')
    }

    let response: Response
    try {
      response = await fetcher(`${origin}${endpoint}`, write ? {
        method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: payload, credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
      } : {
        method, headers: { Authorization: `Bearer ${token}`, Accept: csv ? 'text/csv' : 'application/json' },
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
      })
    } catch {
      checkCancellation(signal)
      throw new ApiClientError(503, write ? WRITE_UNKNOWN : UNAVAILABLE)
    }
    checkCancellation(signal)
    // A partial/accepted response is not a completed JSON snapshot; a create
    // must report 201 Created and an update 200 OK, each with the stored record.
    if (response.status !== successStatus) {
      // Error bodies are read only when the caller opts in, and only for the code.
      const code = readErrorCode && response.status >= 400 && response.status < 500 ? await errorCode(response) : undefined
      checkCancellation(signal)
      throw new ApiClientError(response.status, responseMessage(response.status, write), code)
    }
    if (csv) {
      // Read the bytes as sent: a text decode would drop the comments file's byte order mark.
      const type = response.headers.get('Content-Type') ?? ''
      let file: Blob
      try {
        if (!/^text\/csv\b/i.test(type)) throw new Error('Not CSV')
        file = await response.blob()
      } catch {
        checkCancellation(signal)
        throw new ApiClientError(503, 'The downloaded file could not be verified. Try again later.')
      }
      checkCancellation(signal)
      return new Blob([file], { type: 'text/csv;charset=utf-8' })
    }
    let result: unknown
    try {
      result = await response.json()
    } catch {
      checkCancellation(signal)
      throw new ApiClientError(503, write ? WRITE_UNKNOWN : 'The API response could not be verified. Try loading again later.')
    }
    checkCancellation(signal)
    return result
  }

  return {
    get: (path, signal, query) => send('GET', path, undefined, signal, query),
    getCsv: (path, signal, query) => send('GET', path, undefined, signal, query, 200, false, true) as Promise<Blob>,
    post: (path, body, signal) => send('POST', path, body, signal),
    post200: (path, body, signal) => send('POST', path, body, signal, undefined, 200),
    put: (path, body, signal) => send('PUT', path, body, signal),
    postCoded: (path, body, signal) => send('POST', path, body, signal, undefined, 201, true),
    putCoded: (path, body, signal) => send('PUT', path, body, signal, undefined, 200, true),
  }
}

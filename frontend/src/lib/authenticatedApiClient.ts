export class ApiClientError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
  }
}

export interface AuthenticatedApiClient {
  get(path: string, signal?: AbortSignal): Promise<unknown>
}

const UNAVAILABLE = 'The API service is unavailable. Try loading again later.'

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

function checkCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError')
}

function responseMessage(status: number): string {
  switch (status) {
    case 401: return 'Your session has expired or your account is inactive. Sign in again.'
    case 403: return 'You do not have permission to access this information.'
    case 404: return 'This API endpoint is not ready. Ask the project maintainer.'
    case 429: return 'Too many requests. Wait a moment before loading again.'
    default: return UNAVAILABLE
  }
}

/** Read-only transport: fresh caller-owned tokens, no stored credentials or retries. */
export function createAuthenticatedApiClient(
  baseUrl: string,
  getAccessToken: () => Promise<string | null>,
  fetcher: typeof fetch = fetch,
): AuthenticatedApiClient {
  const origin = apiOrigin(baseUrl)

  return {
    async get(path, signal) {
      const endpoint = endpointPath(path)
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
        throw new ApiClientError(401, 'Sign in before loading this information.')
      }

      let response: Response
      try {
        response = await fetcher(`${origin}${endpoint}`, {
          method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
        })
      } catch {
        checkCancellation(signal)
        throw new ApiClientError(503, UNAVAILABLE)
      }
      checkCancellation(signal)
      // A partial/accepted response is not a completed JSON GET snapshot.
      if (response.status !== 200) throw new ApiClientError(response.status, responseMessage(response.status))
      let result: unknown
      try {
        result = await response.json()
      } catch {
        checkCancellation(signal)
        throw new ApiClientError(503, 'The API response could not be verified. Try loading again later.')
      }
      checkCancellation(signal)
      return result
    },
  }
}

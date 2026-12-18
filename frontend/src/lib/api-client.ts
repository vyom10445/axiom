// The centralized API client. Every request to the Axiom backend goes through
// apiRequest(), so the base URL, the /api/v1 prefix, JSON handling, timeouts and
// error handling are defined once. Feature code calls typed endpoint functions
// (e.g. features/system-status/api.ts), never fetch() with a hardcoded URL.

const API_PREFIX = '/api/v1'
const DEFAULT_TIMEOUT_MS = 15_000

/**
 * Any failed API call. `status` is the HTTP status code, or 0 when no response
 * arrived at all (backend down, CORS blocked, timeout, network error).
 */
export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }

  get isNetworkError(): boolean {
    return this.status === 0
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** Serialized as JSON. */
  body?: unknown
  /** Lets the caller cancel (e.g. when a component unmounts). */
  signal?: AbortSignal
  timeoutMs?: number
}

function apiBaseUrl(): string {
  const base = import.meta.env.VITE_API_BASE_URL
  if (!base) {
    throw new ApiError('VITE_API_BASE_URL is not set. Copy frontend/.env.example to frontend/.env.', 0)
  }
  return base.replace(/\/+$/, '') // drop a trailing slash so paths join cleanly
}

/**
 * FastAPI errors look like {"detail": "..."}. Validation errors (422) carry a
 * list instead, {"detail": [{"loc": [...], "msg": "..."}]}: use the first message.
 * Otherwise fall back to the status text.
 */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    if (body && typeof body === 'object' && 'detail' in body) {
      const { detail } = body
      if (typeof detail === 'string') return detail
      if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') return detail[0].msg
    }
  } catch {
    // Not JSON: use the status line below.
  }
  return `${response.status} ${response.statusText}`.trim()
}

/** `path` is relative to /api/v1, e.g. apiRequest('/health'). */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options

  // Abort if the caller cancels OR the timeout expires, whichever comes first.
  const timeout = AbortSignal.timeout(timeoutMs)
  const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout

  let response: Response
  try {
    response = await fetch(`${apiBaseUrl()}${API_PREFIX}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: combinedSignal,
    })
  } catch (error) {
    if (signal?.aborted) throw error // cancelled by the caller: not an API failure
    if (timeout.aborted) throw new ApiError(`Request timed out after ${timeoutMs / 1000}s`, 0)
    if (error instanceof ApiError) throw error
    // fetch() only rejects when no response arrived. The browser deliberately
    // hides the reason (backend down? CORS? offline?) from JavaScript.
    throw new ApiError('Could not reach the Axiom API', 0)
  }

  if (!response.ok) {
    throw new ApiError(await errorMessage(response), response.status)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

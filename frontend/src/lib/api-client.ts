// The centralized API client. Every request to the Axiom backend goes through
// apiRequest(), so the base URL, the /api/v1 prefix, JSON handling, timeouts and
// error handling are defined once. Feature code calls typed endpoint functions
// (e.g. features/system-status/api.ts), never fetch() with a hardcoded URL.
//
//   apiRequest  JSON requests, with fetch()
//   apiUpload   multipart uploads that report progress, with XMLHttpRequest
//   apiUrl      the absolute URL of an endpoint, for links the browser opens itself
//
// Who is signed in travels in an HttpOnly cookie. The API is another origin (another port in
// development), where browsers send cookies only if the request asks for it: `credentials`.

const API_PREFIX = '/api/v1'
// Long, because a free host puts the API to sleep when nobody uses it, and waking takes about a
// minute (`useWaking` says so on screen). An API that isn't running at all fails at once.
const DEFAULT_TIMEOUT_MS = 110_000

/**
 * Any failed API call. `status` is the HTTP status code, or 0 when no response
 * arrived at all (backend down, CORS blocked, timeout, network error).
 */
export class ApiError extends Error {
  readonly status: number
  /** The API's machine-readable reason, when it gives one (e.g. `not_signed_in`). */
  readonly code: string | null

  constructor(message: string, status: number, code: string | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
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
  // In production, unset means the page's own address: the host forwards /api to the API
  // (frontend/vercel.json), so the session cookie belongs to one site.
  const base = import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.PROD ? '' : undefined)
  if (base === undefined) {
    throw new ApiError('VITE_API_BASE_URL is not set. Copy frontend/.env.example to frontend/.env.', 0)
  }
  return base.replace(/\/+$/, '') // drop a trailing slash so paths join cleanly
}

/**
 * FastAPI errors look like {"detail": "..."}. Validation errors (422) carry a
 * list instead, {"detail": [{"loc": [...], "msg": "..."}]}: use the first message.
 * Returns null when the body has neither (the caller falls back to the status text).
 */
function detailMessage(body: unknown): string | null {
  if (body && typeof body === 'object' && 'detail' in body) {
    const { detail } = body
    if (typeof detail === 'string') return detail
    // Pydantic prefixes custom validator messages with "Value error, ": not for people.
    if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') return detail[0].msg.replace(/^Value error, /, '')
  }
  return null
}

const signedOutListeners = new Set<() => void>()

/** Be told when the API answers that there's no valid session. Returns the unsubscribe function. */
export function onSignedOut(listener: () => void): () => void {
  signedOutListeners.add(listener)
  return () => {
    signedOutListeners.delete(listener)
  }
}

/** The error for a refused request. The one place that sees every failure, so it also reports a lost session. */
function failure(status: number, statusText: string, body: unknown): ApiError {
  const code = body && typeof body === 'object' && 'code' in body && typeof body.code === 'string' ? body.code : null
  if (status === 401 && code === 'not_signed_in') for (const listener of signedOutListeners) listener()
  return new ApiError(detailMessage(body) ?? `${status} ${statusText}`.trim(), status, code)
}

async function responseError(response: Response): Promise<ApiError> {
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    // Not JSON: use the status line below.
  }
  return failure(response.status, response.statusText, body)
}

/**
 * The absolute URL of an endpoint, e.g. apiUrl('/papers/1/file'), for things the
 * browser requests by itself: a link that opens a PDF in a new tab, an <iframe>.
 */
export function apiUrl(path: string): string {
  return `${apiBaseUrl()}${API_PREFIX}${path}`
}

/** `path` is relative to /api/v1, e.g. apiRequest('/health'). */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options

  // Abort if the caller cancels OR the timeout expires, whichever comes first.
  const timeout = AbortSignal.timeout(timeoutMs)
  const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout

  let response: Response
  try {
    response = await fetch(apiUrl(path), {
      method,
      credentials: 'include',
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
    throw await responseError(response)
  }
  if (response.status === 204) {
    return undefined as T
  }
  try {
    return (await response.json()) as T
  } catch {
    // Some hosts answer with a page of their own while the API starts.
    throw new ApiError('Axiom is still starting. Try again in a moment', 0)
  }
}

export type UploadProgress = {
  /** Bytes of the request body sent so far (file plus a little multipart framing). */
  loaded: number
  total: number
}

type UploadOptions = {
  onProgress?: (progress: UploadProgress) => void
  /** Aborting cancels the upload; the promise then rejects with an AbortError. */
  signal?: AbortSignal
}

/**
 * POST a multipart form (e.g. a file) and report upload progress.
 *
 * Why not fetch()? fetch can stream a *response*, but browsers don't report how
 * much of a *request* body has been sent. XMLHttpRequest does: `xhr.upload`
 * fires `progress` events as bytes leave the browser. It has no timeout here,
 * because a large file on a slow connection can legitimately take minutes.
 *
 * Don't set Content-Type: for FormData the browser writes
 * "multipart/form-data; boundary=…" itself, and only it knows the boundary.
 */
export function apiUpload<T>(path: string, form: FormData, { onProgress, signal }: UploadOptions = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'))
      return
    }
    let url: string
    try {
      url = apiUrl(path)
    } catch (error) {
      reject(error)
      return
    }

    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.withCredentials = true // the session cookie, like fetch's `credentials`
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress?.({ loaded: event.loaded, total: event.total })
    })
    xhr.addEventListener('load', () => {
      let body: unknown = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        // Not JSON: handled below.
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T)
      else reject(failure(xhr.status, xhr.statusText, body))
    })
    // Like fetch(), XHR can't tell us *why* no response arrived (server down, CORS,
    // offline, or the server closing the connection early on an oversized body).
    xhr.addEventListener('error', () => reject(new ApiError('Could not reach the Axiom API', 0)))
    xhr.addEventListener('abort', () => reject(new DOMException('Upload cancelled', 'AbortError')))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}

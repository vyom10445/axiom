// A small wrapper around fetch() for calling the Axiom backend.
// All requests go through apiGet so the base URL and error handling live in one place.

export type HealthResponse = {
  status: 'ok'
  service: string
  version: string
  environment: string
}

function apiBaseUrl(): string {
  const base = import.meta.env.VITE_API_BASE_URL
  if (!base) {
    throw new Error('VITE_API_BASE_URL is not set. Copy frontend/.env.example to frontend/.env.')
  }
  return base.replace(/\/+$/, '') // drop a trailing slash so paths join cleanly
}

async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw new Error(`Request to ${path} failed: ${response.status} ${response.statusText}`)
  }
  return (await response.json()) as T
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiGet<HealthResponse>('/api/health', signal)
}

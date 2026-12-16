// Typed endpoint functions for the backend health checks.
// Response types mirror backend/app/schemas/health.py.

import { apiRequest } from '../../lib/api-client'

export type ApiHealth = {
  status: 'ok'
  service: string
  version: string
  environment: string
}

export type DatabaseHealth = {
  status: 'ok'
  postgres_version: string
  pgvector_version: string | null
}

export function getApiHealth(signal: AbortSignal): Promise<ApiHealth> {
  return apiRequest<ApiHealth>('/health', { signal })
}

export function getDatabaseHealth(signal: AbortSignal): Promise<DatabaseHealth> {
  return apiRequest<DatabaseHealth>('/health/db', { signal })
}

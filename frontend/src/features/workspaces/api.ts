// Typed endpoint functions for research workspaces.
// Types mirror backend/app/schemas/workspaces.py; keep them in step by hand.
// The backend acts as its development-only local user (no authentication yet),
// so there's nothing identity-related to send from here.

import { apiRequest } from '@/lib/api-client'

export type Workspace = {
  id: string
  owner_id: string
  name: string
  description: string | null
  /** ISO 8601 with a timezone offset. */
  created_at: string
  updated_at: string
}

export type WorkspaceList = {
  items: Workspace[]
  total: number
  limit: number
  offset: number
}

export type WorkspaceInput = {
  name: string
  description: string | null
}

/** PATCH body: only the fields that changed. `description: null` clears it. */
export type WorkspaceChanges = Partial<WorkspaceInput>

/** Mirrors the backend's validation, so most mistakes are caught before a request. */
export const NAME_MAX_LENGTH = 200
export const DESCRIPTION_MAX_LENGTH = 5000
export const PAGE_SIZE = 50

export function listWorkspaces(signal: AbortSignal, { limit = PAGE_SIZE, offset = 0 } = {}): Promise<WorkspaceList> {
  return apiRequest<WorkspaceList>(`/workspaces?limit=${limit}&offset=${offset}`, { signal })
}

export function getWorkspace(id: string, signal: AbortSignal): Promise<Workspace> {
  // encodeURIComponent: the id comes from the URL bar, so treat it as untrusted text.
  return apiRequest<Workspace>(`/workspaces/${encodeURIComponent(id)}`, { signal })
}

export function createWorkspace(input: WorkspaceInput): Promise<Workspace> {
  return apiRequest<Workspace>('/workspaces', { method: 'POST', body: input })
}

export function updateWorkspace(id: string, changes: WorkspaceChanges): Promise<Workspace> {
  return apiRequest<Workspace>(`/workspaces/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes })
}

/**
 * How many Library papers are linked to this workspace. Asks for a one-item page
 * and reads `total`: the Library owns papers, this feature only needs the count.
 */
export async function countWorkspacePapers(id: string, signal: AbortSignal): Promise<number> {
  const page = await apiRequest<{ total: number }>(`/papers?workspace_id=${encodeURIComponent(id)}&limit=1`, { signal })
  return page.total
}

export function deleteWorkspace(id: string): Promise<void> {
  return apiRequest<void>(`/workspaces/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

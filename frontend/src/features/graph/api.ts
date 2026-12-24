// Typed endpoint functions for the Research Graph (types in types.ts).
// Features don't import each other, so the workspace slice used here is declared in types.ts.

import { apiRequest } from '@/lib/api-client'
import type { OpenAlexLink, ResearchGraph, Workspace } from './types'

export type * from './types'

export function getGraph(workspaceId: string | null, signal?: AbortSignal): Promise<ResearchGraph> {
  const query = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : ''
  return apiRequest<ResearchGraph>(`/graph${query}`, { signal })
}

export function linkOpenAlex(paperId: string): Promise<OpenAlexLink> {
  return apiRequest<OpenAlexLink>(`/papers/${paperId}/openalex`, { method: 'POST' })
}

export async function listWorkspaces(signal?: AbortSignal): Promise<Workspace[]> {
  const page = await apiRequest<{ items: Workspace[] }>('/workspaces?limit=100', { signal })
  return page.items
}

// Typed endpoint functions for research workspaces.
// Types mirror backend/app/schemas/workspaces.py; keep them in step by hand.
// Whose they are comes from the session cookie: nothing identity-related is sent from here.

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

// --- the research workflow, started from a workspace (AI Research Agents, §4.21) ------------
// Only the slices this page needs; the full types are in features/agents/api.ts.

export const WORKFLOW_MIN_PAPERS = 2
export const WORKFLOW_MAX_PAPERS = 5

export type WorkspacePaper = {
  id: string
  title: string
  publication_year: number | null
  file: { embedding_status: string | null } | null
}

export type WorkspaceWorkflow = {
  id: string
  status: 'queued' | 'running' | 'completed' | 'failed'
  interrupted: boolean
  papers: { letter: string; paper_id: string; title: string }[]
  created_at: string
}

export type ReadyInputs = { papers: WorkspacePaper[]; analyzed: Set<string>; workflows: WorkspaceWorkflow[] }

/** The workspace's papers, which have a current analysis, and its earlier workflows. */
export async function getSynthesisInputs(workspaceId: string, signal: AbortSignal): Promise<ReadyInputs> {
  const id = encodeURIComponent(workspaceId)
  const [papers, analyses, workflows] = await Promise.all([
    apiRequest<{ items: WorkspacePaper[] }>(`/papers?workspace_id=${id}&limit=100&sort=title`, { signal }),
    apiRequest<{ items: { paper_id: string; stale: string | null }[] }>('/analyses', { signal }),
    apiRequest<{ items: WorkspaceWorkflow[] }>(`/research-workflows?workspace_id=${id}`, { signal }),
  ])
  return { papers: papers.items, analyzed: new Set(analyses.items.filter((a) => !a.stale).map((a) => a.paper_id)), workflows: workflows.items }
}

/** Queue a workflow over these papers (lettered A, B, … in this order). It runs on the server. */
export function startWorkflow(workspaceId: string, paperIds: string[]): Promise<{ id: string }> {
  return apiRequest<{ id: string }>('/research-workflows', { method: 'POST', body: { workspace_id: workspaceId, paper_ids: paperIds } })
}

// --- what other modules keep for this workspace ----------------------------------------------

export type WorkspaceExperiment = { id: string; name: string; last_activity_at: string; runs: Record<string, number> }
export type WorkspaceGapAnalysis = {
  id: string
  papers: { paper_id: string }[]
  workspace: { id: string } | null
  generated_at: string
  stale: string | null
  counts: { stated: number; pattern: number; hypothesis: number }
}

export async function listWorkspaceExperiments(workspaceId: string, signal: AbortSignal): Promise<WorkspaceExperiment[]> {
  return (await apiRequest<{ items: WorkspaceExperiment[] }>(`/experiments?workspace_id=${encodeURIComponent(workspaceId)}`, { signal })).items
}

/**
 * The API lists every gap analysis (a short list); this keeps the ones made from this
 * workspace, and the ones that read only papers that are in it. A research synthesis makes
 * the second kind: it names its papers, not the workspace.
 */
export async function listWorkspaceGaps(workspaceId: string, signal: AbortSignal): Promise<WorkspaceGapAnalysis[]> {
  const [all, papers] = await Promise.all([
    apiRequest<{ items: WorkspaceGapAnalysis[] }>('/gap-analyses', { signal }),
    apiRequest<{ items: { id: string }[] }>(`/papers?workspace_id=${encodeURIComponent(workspaceId)}&limit=100`, { signal }),
  ])
  const members = new Set(papers.items.map((p) => p.id))
  return all.items.filter((g) => g.workspace?.id === workspaceId || g.papers.every((p) => members.has(p.paper_id)))
}

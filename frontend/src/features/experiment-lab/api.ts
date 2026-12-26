// Typed endpoint functions for the Experiment Lab (backend/app/api/routes/experiments.py).
// The types are in types.ts. Features don't import each other, so the paper and
// workspace slices used for linking are declared here.

import { apiRequest } from '@/lib/api-client'
import type { GapSource } from './gap-draft'
import type { ExecutionInfo, Experiment, ExperimentFields, ExperimentSummary, MetricRecord, NewExecution, NewRun, Run, RunChanges } from './types'

export type * from './types'

export type PaperOption = { id: string; title: string; publication_year: number | null }
export type WorkspaceOption = { id: string; name: string }

export function listExperiments(signal: AbortSignal): Promise<{ items: ExperimentSummary[] }> {
  return apiRequest('/experiments', { signal })
}

export function getExperiment(id: string, signal: AbortSignal): Promise<Experiment> {
  return apiRequest(`/experiments/${id}`, { signal })
}

export function createExperiment(fields: ExperimentFields): Promise<Experiment> {
  return apiRequest('/experiments', { method: 'POST', body: fields })
}

export function updateExperiment(id: string, fields: Partial<ExperimentFields>): Promise<Experiment> {
  return apiRequest(`/experiments/${id}`, { method: 'PATCH', body: fields })
}

export function deleteExperiment(id: string): Promise<void> {
  return apiRequest(`/experiments/${id}`, { method: 'DELETE' })
}

export function createRun(experimentId: string, fields: NewRun): Promise<Run> {
  return apiRequest(`/experiments/${experimentId}/runs`, { method: 'POST', body: fields })
}

export function updateRun(experimentId: string, runId: string, changes: RunChanges): Promise<Run> {
  return apiRequest(`/experiments/${experimentId}/runs/${runId}`, { method: 'PATCH', body: changes })
}

export function deleteRun(experimentId: string, runId: string): Promise<void> {
  return apiRequest(`/experiments/${experimentId}/runs/${runId}`, { method: 'DELETE' })
}

export function replaceMetrics(experimentId: string, runId: string, metrics: MetricRecord[]): Promise<Run> {
  return apiRequest(`/experiments/${experimentId}/runs/${runId}/metrics`, { method: 'PUT', body: { metrics } })
}

export function listPapers(signal: AbortSignal): Promise<{ items: PaperOption[]; total: number }> {
  return apiRequest('/papers?limit=100&sort=title', { signal })
}

export function listWorkspaces(signal: AbortSignal): Promise<{ items: WorkspaceOption[]; total: number }> {
  return apiRequest('/workspaces?limit=100', { signal })
}

// --- execution (Session 4.8): the API only queues; a separate worker process runs them ---

export function getExecutionInfo(signal: AbortSignal): Promise<ExecutionInfo> {
  return apiRequest('/execution', { signal })
}

export function queueExecution(experimentId: string, body: NewExecution): Promise<Run> {
  return apiRequest(`/experiments/${experimentId}/executions`, { method: 'POST', body })
}

export function cancelRun(experimentId: string, runId: string): Promise<Run> {
  return apiRequest(`/experiments/${experimentId}/runs/${runId}/cancel`, { method: 'POST' })
}

/** The gap analysis an experiment is being planned from (Research Gap Intelligence). */
export function getGapSource(id: string, signal: AbortSignal): Promise<GapSource> {
  return apiRequest(`/gap-analyses/${encodeURIComponent(id)}`, { signal })
}

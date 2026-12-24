// Words shared by the Experiment Lab's pages (component files export only components,
// for fast refresh).

import type { ExperimentFields, Goal, RunStatus } from './types'

export const STATUS_LABEL: Record<RunStatus, string> = {
  planned: 'Planned',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

/** What reporting a status means, for the status menu. */
export const STATUS_HINT: Record<RunStatus, string> = {
  planned: 'Not started yet',
  running: 'Started; results can be recorded as they come in',
  completed: 'Finished as intended',
  failed: 'Stopped by an error or a crash',
  cancelled: 'Stopped on purpose before the end',
}

export const GOAL_LABEL: Record<Goal, string> = { higher: 'Higher is better', lower: 'Lower is better' }

/** "2 completed, 1 running", in status order, leaving out zeros. */
export function describeCounts(counts: Record<RunStatus, number>): string {
  const parts = (Object.keys(STATUS_LABEL) as RunStatus[]).filter((s) => counts[s] > 0).map((s) => `${counts[s]} ${s}`)
  return parts.length ? parts.join(', ') : 'No runs yet'
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A new experiment's form: one empty metric row to start from. */
export const EMPTY_EXPERIMENT: ExperimentFields = {
  name: '',
  description: null,
  hypothesis: null,
  method: null,
  dataset: null,
  dataset_details: null,
  metrics: [{ name: '', goal: null }],
  workspace_id: null,
  paper_id: null,
}

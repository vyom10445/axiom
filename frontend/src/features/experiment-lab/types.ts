// The Experiment Lab's API types. Mirrors backend/app/schemas/experiments.py; keep them in
// step by hand. No imports, so the Node test runner can type-check the modules that use them.
//
// Everything here is a record of what the user designed and reports. Axiom runs nothing:
// a run's status, times and results are the user's own report.

export type RunStatus = 'planned' | 'running' | 'completed' | 'failed' | 'cancelled'
export type Goal = 'higher' | 'lower'
/** A parameter keeps its JSON type: `true`, `3`, `0.001` and `"adamw"` are four kinds. */
export type ParameterValue = string | number | boolean

export type Parameter = { name: string; value: ParameterValue }
export type MetricGoal = { name: string; goal: Goal | null }
export type MetricPoint = { step: number; value: number }
/** One metric of one run: its final value, its curve, or both. */
export type MetricRecord = { name: string; value: number | null; points: MetricPoint[] }

export type Run = {
  id: string
  experiment_id: string
  based_on_id: string | null
  name: string
  status: RunStatus
  parameters: Parameter[]
  notes: string | null
  created_at: string
  updated_at: string
  started_at: string | null
  completed_at: string | null
  metrics: MetricRecord[]
}

export type Experiment = {
  id: string
  name: string
  description: string | null
  hypothesis: string | null
  method: string | null
  dataset: string | null
  dataset_details: string | null
  metrics: MetricGoal[]
  workspace: { id: string; name: string } | null
  paper: { id: string; title: string } | null
  created_at: string
  updated_at: string
  runs: Run[]
}

export type ExperimentSummary = {
  id: string
  name: string
  description: string | null
  method: string | null
  dataset: string | null
  metrics: MetricGoal[]
  workspace: { id: string; name: string } | null
  paper: { id: string; title: string } | null
  created_at: string
  last_activity_at: string
  runs: Record<RunStatus, number>
}

/** What the experiment form sends (create, or PATCH with every field). */
export type ExperimentFields = {
  name: string
  description: string | null
  hypothesis: string | null
  method: string | null
  dataset: string | null
  dataset_details: string | null
  metrics: MetricGoal[]
  workspace_id: string | null
  paper_id: string | null
}

export type RunChanges = Partial<{
  name: string
  parameters: Parameter[]
  notes: string | null
  status: RunStatus
  started_at: string | null
  completed_at: string | null
}>

export type NewRun = RunChanges & { based_on_id?: string }

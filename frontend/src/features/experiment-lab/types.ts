// The Experiment Lab's API types. Mirrors backend/app/schemas/experiments.py; keep them in
// step by hand. No imports, so the Node test runner can type-check the modules that use them.
//
// A run is either a record the user reports (origin "reported": its status, times and
// results are the user's own report) or an execution of one of Axiom's predefined templates
// (origin "executed", Session 4.8: everything about it comes from the execution).

/** What a user can report about a run done elsewhere. "queued" belongs to execution only. */
export type ReportedStatus = 'planned' | 'running' | 'completed' | 'failed' | 'cancelled'
export type RunStatus = ReportedStatus | 'queued'
export type Origin = 'reported' | 'executed'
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
  origin: Origin
  execution: Execution | null
}

/** What Axiom's execution recorded about an executed run. */
export type Execution = {
  template: string
  template_version: number
  queued_at: string | null
  heartbeat_at: string | null
  progress: number | null
  cancel_requested: boolean
  failure_code: string | null
  failure_detail: string | null
  logs: string | null
  environment: {
    python?: string
    numpy?: string
    platform?: string
    duration_seconds?: number
    peak_memory_mb?: number | null
    exit_code?: number | null
    limits?: { wall_seconds: number; cpu_seconds: number; memory_mb: number; processes: number }
  } | null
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
  status: ReportedStatus
  started_at: string | null
  completed_at: string | null
}>

export type NewRun = RunChanges & { based_on_id?: string }

// --- execution (Session 4.8) -------------------------------------------------------

export type TemplateParam = {
  name: string
  kind: 'float' | 'int' | 'choice'
  default: number | string
  description: string
  minimum: number | null
  maximum: number | null
  choices: string[]
  /** Spans orders of magnitude, like a learning rate. */
  log: boolean
}

export type TemplateMetric = { name: string; goal: Goal | null; description: string; curve: boolean }

export type Template = {
  id: string
  version: number
  title: string
  summary: string
  params: TemplateParam[]
  metrics: TemplateMetric[]
  notes: string[]
}

export type ExecutionInfo = {
  templates: Template[]
  limits: { wall_seconds: number; cpu_seconds: number; memory_mb: number; processes: number; max_active_per_user: number }
  worker: { online: boolean; last_seen_at: string | null; command: string }
  supported: boolean
}

export type NewExecution = {
  template: string
  parameters: Record<string, number | string>
  name?: string
  notes?: string | null
  based_on_id?: string
}

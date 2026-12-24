// Typed endpoint functions for AI Research Agents: the research analysis workflow.
// Mirrors backend/app/schemas/research_workflows.py; keep them in step by hand.

import { apiRequest } from '@/lib/api-client'

export type WorkflowStatus = 'queued' | 'running' | 'completed' | 'failed'
export type StepStatus = 'pending' | 'running' | 'completed' | 'skipped' | 'failed'
export type StepKind = 'analyze' | 'compare' | 'find_gaps' | 'synthesize'
/** How a statement is known; a sentence is as strong as the weakest statement it cites. */
export type Basis = 'stated' | 'pattern' | 'inferred' | 'hypothesis'

export type Step = {
  key: string
  kind: StepKind
  title: string
  paper_id: string | null
  letter: string | null
  status: StepStatus
  started_at: string | null
  completed_at: string | null
  /** What the step did, or why it was skipped (a current result was reused). */
  detail: string | null
  output: Record<string, string> | null
  error: { code: string; message: string; retry_after: number | null } | null
}

export type WorkflowPaper = { letter: string; paper_id: string; title: string }

export type PassageRef = { letter: string; number: number }

export type Passage = {
  number: number
  text: string
  section: string | null
  start_page: number
  end_page: number
  /** "p. 4" or "pp. 4–5": PDF pages, as the Reader numbers them. */
  page_label: string
}

/** A verified statement from an earlier step: C… comparison, G… gaps, L… a paper's own limitations. */
export type Statement = {
  source: 'comparison' | 'gaps' | 'analysis'
  kind: string
  topic: string
  text: string
  basis: Basis
  papers: string[]
  sources: PassageRef[]
  research_question?: string | null
  flags: Record<string, unknown>
}

export type SentenceProblem = 'no_valid_statements' | 'named_paper_not_cited'

export type Sentence = {
  text: string
  statements: string[]
  /** Ids the model cited that weren't supplied. */
  invalid_statements: string[]
  /** Unsupported sentences are never shown as findings. */
  status: 'supported' | 'unsupported'
  basis: Basis | null
  papers: string[]
  sources: PassageRef[]
  problems: SentenceProblem[]
  uncovered_papers: string[]
  unmatched_numbers: string[]
  unmatched_quotes: string[]
  overclaims: string[]
  miscounts: string[]
}

export type Synthesis = {
  papers: { letter: string; paper_id: string; title: string; publication_year: number | null }[]
  sections: { key: string; title: string; sentences: Sentence[] }[]
  statements: Record<string, Statement>
  /** Built in code from the gap analysis and the papers' analyses, not written by the model. */
  recurring_limitations: { across_papers: string[]; by_paper: Record<string, string[]> }
  passages: Record<string, Passage[]>
  coverage: {
    statements_supplied: number
    statements_omitted: number
    excluded: Record<string, number>
    sentences: number
    unsupported_sentences: number
  }
  sources: { comparison_id: string; gap_analysis_id: string }
}

export type WorkflowSummary = {
  id: string
  workspace: { id: string; name: string } | null
  papers: WorkflowPaper[]
  status: WorkflowStatus
  /** Queued or running, but nothing has happened for a long time (the server restarted). */
  interrupted: boolean
  current_step: string | null
  steps_done: number
  steps_total: number
  llm_requests: number
  created_at: string
  started_at: string | null
  completed_at: string | null
}

export type Workflow = WorkflowSummary & {
  steps: Step[]
  comparison_id: string | null
  gap_analysis_id: string | null
  synthesis: Synthesis | null
  model: string | null
  synthesizer_version: number | null
}

export function listWorkflows(signal: AbortSignal): Promise<{ items: WorkflowSummary[] }> {
  return apiRequest('/research-workflows', { signal })
}

export function getWorkflow(id: string, signal: AbortSignal): Promise<Workflow> {
  return apiRequest<Workflow>(`/research-workflows/${encodeURIComponent(id)}`, { signal })
}

/** Continue at the step that failed; the finished steps aren't repeated. */
export function resumeWorkflow(id: string): Promise<Workflow> {
  return apiRequest<Workflow>(`/research-workflows/${encodeURIComponent(id)}/resume`, { method: 'POST' })
}

export function deleteWorkflow(id: string): Promise<void> {
  return apiRequest<void>(`/research-workflows/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

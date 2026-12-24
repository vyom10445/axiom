// Words for the research workflow, shared by its components (component files export
// only components, for fast refresh).

import type { Basis, SentenceProblem, Statement, StepStatus, WorkflowStatus, WorkflowSummary } from './api'

export const POLL_MS = 1500

export const WORKFLOW_STATUS: Record<WorkflowStatus, string> = {
  queued: 'Waiting to start',
  running: 'Running',
  completed: 'Complete',
  failed: 'Stopped',
}

export const STEP_STATUS: Record<StepStatus, string> = {
  pending: 'Not started',
  running: 'Running',
  completed: 'Done',
  skipped: 'Reused',
  failed: 'Failed',
}

export const BASIS: Record<Basis, { label: string; description: string }> = {
  stated: { label: 'Stated', description: 'The papers say it themselves, in the passages cited.' },
  pattern: { label: 'Pattern', description: 'Inferred from what two or more of the papers do or report.' },
  inferred: { label: 'Inferred', description: 'Read from the papers’ passages rather than said in so many words.' },
  hypothesis: { label: 'Hypothesis', description: 'A possibility the evidence points to, not a finding.' },
}

export const PROBLEM: Record<SentenceProblem, string> = {
  no_valid_statements: 'It cites none of the statements it was given.',
  named_paper_not_cited: 'It names a paper that none of its statements is about.',
}

const KIND: Record<string, string> = {
  similarity: 'Similarity',
  difference: 'Difference',
  conflict: 'Conflict',
  limitation: 'Stated limitation',
  repeated_limitation: 'Repeated limitation',
  underexplored_direction: 'Underexplored direction',
  methodological_weakness: 'Methodological weakness',
  conflicting_findings: 'Conflicting findings',
  opportunity: 'Opportunity',
}

const SOURCE: Record<Statement['source'], string> = {
  comparison: 'From the comparison',
  gaps: 'From the gap analysis',
  analysis: 'From the paper’s analysis',
}

export function statementLabel(s: Statement): string {
  return `${KIND[s.kind] ?? s.kind}, ${SOURCE[s.source].toLowerCase()}`
}

export function isActive(w: Pick<WorkflowSummary, 'status' | 'interrupted'>): boolean {
  return (w.status === 'queued' || w.status === 'running') && !w.interrupted
}

export function canResume(w: Pick<WorkflowSummary, 'status' | 'interrupted'>): boolean {
  return w.status === 'failed' || w.interrupted
}

export function workflowTitle(w: Pick<WorkflowSummary, 'workspace' | 'papers'>): string {
  return w.workspace ? `Synthesis of ${w.workspace.name}` : `Synthesis of ${w.papers.length} papers`
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

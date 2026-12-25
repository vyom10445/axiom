// Typed endpoint functions for recent activity.
// Types mirror backend/app/schemas/activity.py; keep them in step by hand.

import { apiRequest } from '@/lib/api-client'

export type ActivityKind =
  | 'paper_added'
  | 'workspace_created'
  | 'paper_analyzed'
  | 'papers_compared'
  | 'gaps_found'
  | 'experiment_created'
  | 'run_completed'
  | 'synthesis_completed'

export type ActivityItem = {
  kind: ActivityKind
  /** The record to open (for a run, its experiment). */
  id: string
  /** null where the record has no name: comparisons, gap analyses, a deleted workspace. */
  title: string | null
  at: string
}

export function listActivity(signal: AbortSignal) {
  return apiRequest<{ items: ActivityItem[] }>('/activity', { signal })
}

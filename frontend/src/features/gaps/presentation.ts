// Words and labels shared by the gap pages (kept out of component files for fast refresh).

import type { Level } from './api'

export const LEVELS: Record<Level, { label: string; steps: number; description: string; rule: string }> = {
  stated: {
    label: 'Stated by the papers',
    steps: 3,
    description: 'The papers say it themselves, in their limitations, future work or results. Each cited passage is one where that paper’s analysis records it as stated.',
    rule: 'border-solid border-stage-create',
  },
  pattern: {
    label: 'Pattern across papers',
    steps: 2,
    description: 'Inferred from what two or more of the papers do or report, with a passage from each.',
    rule: 'border-solid border-subtle-foreground',
  },
  hypothesis: {
    label: 'Hypothesis',
    steps: 1,
    description: 'A possibility suggested from the evidence. It isn’t established, and other research may already address it.',
    rule: 'border-dashed border-subtle-foreground',
  },
}

export function corpusTitle(papers: number, workspace: { name: string } | null): string {
  return workspace ? `Gaps in ${workspace.name}` : `Gaps across ${papers} papers`
}


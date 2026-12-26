// From a possible gap to a draft experiment. Pure, tested by gap-draft.test.ts.
// The draft copies what the gap analysis says and where it came from. It never fills in the
// hypothesis: what to expect, and why, is the researcher's to write.

import type { ExperimentFields } from './types.ts'

/** The slice of a gap analysis this needs (backend/app/schemas/gap_analysis.py). */
export type GapSource = {
  generated_at: string
  papers: { letter: string; paper_id: string; title: string }[]
  corpus: { workspace: { id: string; name: string } | null }
  gaps: {
    title: string
    description: string
    rationale: string
    research_question: string | null
    status: 'stated' | 'pattern' | 'hypothesis' | 'unsupported'
    sources: { letter: string }[]
  }[]
}

const LEVEL = { stated: 'stated in the papers', pattern: 'a pattern across papers', hypothesis: 'a hypothesis' }
const MAX_NAME = 200
const MAX_DESCRIPTION = 5000

/**
 * The gap at `index` as experiment fields, or null when it can't be used: the gaps were
 * found again since the link was made (`foundAt` differs, so the index may mean another
 * gap), there's no such gap, or it failed its evidence checks.
 */
export function draftFromGap(analysis: GapSource, index: number, foundAt: string, date: string): Partial<ExperimentFields> | null {
  const gap = analysis.gaps[index]
  if (!gap || gap.status === 'unsupported' || analysis.generated_at !== foundAt) return null
  const letters = new Set(gap.sources.map((s) => s.letter))
  const cited = analysis.papers.filter((p) => letters.has(p.letter))
  const description = [
    `From a possible gap found on ${date} across ${analysis.papers.length} papers. Evidence level: ${LEVEL[gap.status]}.`,
    gap.research_question && `Question: ${gap.research_question}`,
    `The gap: ${gap.description}`,
    `Why it was identified: ${gap.rationale}`,
    `Papers it cites: ${cited.map((p) => p.title).join('; ')}.`,
  ]
  return {
    name: gap.title.slice(0, MAX_NAME),
    description: description.filter(Boolean).join('\n\n').slice(0, MAX_DESCRIPTION),
    workspace_id: analysis.corpus.workspace?.id ?? null,
    // An experiment links to one paper: only name one when the gap rests on one.
    paper_id: cited.length === 1 ? cited[0].paper_id : null,
  }
}

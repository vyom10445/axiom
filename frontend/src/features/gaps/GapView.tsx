import { ChevronDown, CircleDashed, FlaskConical, Telescope, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { PaperMark } from '@/components/PaperMark'
import { cn } from '@/lib/utils'
import type { Gap, GapAnalysis, GapKind, GapPaper, GapPassage, GapProblem, Level, StatedItem } from './api'
import { LEVELS } from './presentation'

const stage = STAGE_STYLES.create

type Passages = Map<string, GapPassage> // "A3" → passage
type Papers = Map<string, GapPaper> // "A" → paper

const KINDS: { kind: GapKind; title: string; empty: string }[] = [
  { kind: 'repeated_limitation', title: 'Repeated limitations', empty: 'No limitation shared by two or more of these papers was found with evidence from each.' },
  { kind: 'underexplored_direction', title: 'Underexplored directions', empty: 'No direction these papers leave open was found with evidence.' },
  { kind: 'methodological_weakness', title: 'Methodological weaknesses', empty: 'No weakness in how these papers do or evaluate their work was found with evidence.' },
  { kind: 'conflicting_findings', title: 'Conflicting findings', empty: 'No findings that contradict each other on the same question were found. Results on different data or settings aren’t conflicts.' },
  { kind: 'opportunity', title: 'Research opportunities', empty: 'No research question was suggested from this evidence.' },
]

const ORDER: Level[] = ['stated', 'pattern', 'hypothesis']
const STEP_HEIGHTS = ['h-1.5', 'h-2.5', 'h-3.5']

/** How a gap is known, as three rising steps: three for stated, two for a pattern, one for a hypothesis. */
export function LevelMark({ level, className }: { level: Level; className?: string }) {
  const steps = LEVELS[level].steps
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-end gap-0.5', className)}>
      {STEP_HEIGHTS.map((height, i) => (
        <span key={height} className={cn('w-1 rounded-full', height, i < steps ? stage.bg : 'bg-border')} />
      ))}
    </span>
  )
}

/**
 * The gaps, grouped by kind, each with its checked evidence level, why it was
 * identified, the passages it rests on (side by side, per paper) and a way to check the
 * wider literature. Then each paper's own stated limitations and future work: the
 * explicit layer, without any synthesis. Suggestions that failed a check are kept out
 * of the gaps, behind a disclosure that says why.
 */
export function GapView({ analysis }: { analysis: GapAnalysis }) {
  const passages: Passages = new Map(Object.entries(analysis.passages).flatMap(([letter, ps]) => ps.map((p) => [`${letter}${p.number}`, p] as const)))
  const papers: Papers = new Map(analysis.papers.map((p) => [p.letter, p]))
  const letters = analysis.papers.map((p) => p.letter)
  const shown = analysis.gaps.filter((g) => g.status !== 'unsupported')
  const unsupported = analysis.gaps.filter((g) => g.status === 'unsupported')

  return (
    <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
      <Ledger gaps={shown} />
      <div className="grid min-w-0 gap-14">
        {KINDS.map(({ kind, title, empty }) => {
          const gaps = shown.filter((g) => g.kind === kind).sort((a, b) => ORDER.indexOf(a.status as Level) - ORDER.indexOf(b.status as Level))
          return (
            <section key={kind} id={`kind-${kind}`} aria-labelledby={`kind-${kind}-title`} className="grid scroll-mt-6 gap-5">
              <h2 id={`kind-${kind}-title`} className="m-0 type-heading text-foreground">
                {title}
              </h2>
              {gaps.length > 0 ? (
                <ul role="list" className="m-0 grid max-w-reading list-none gap-8 p-0">
                  {gaps.map((g, i) => (
                    <GapItem
                      key={i}
                      gap={g}
                      papers={papers}
                      passages={passages}
                      letters={letters}
                      // The gap's place in the stored list (this one is filtered and sorted), and which
                      // version of that list: finding gaps again replaces it under the same id.
                      experimentLink={`/experiment-lab?${new URLSearchParams({ gap: analysis.id, item: String(analysis.gaps.indexOf(g)), found: analysis.generated_at })}`}
                    />
                  ))}
                </ul>
              ) : (
                <p className="m-0 flex max-w-reading items-start gap-2 rounded-sm border border-dashed border-border px-3 py-2.5 type-body text-muted-foreground">
                  <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-subtle-foreground" />
                  <span>{empty}</span>
                </p>
              )}
            </section>
          )
        })}

        {unsupported.length > 0 && <Unsupported gaps={unsupported} />}

        <StatedLayer analysis={analysis} papers={papers} passages={passages} />
      </div>
    </div>
  )
}

/** The kinds as a jump list, with how many gaps of each are shown. */
function Ledger({ gaps }: { gaps: Gap[] }) {
  return (
    <nav aria-label="Kinds of gaps" className="lg:sticky lg:top-6 lg:self-start">
      <p className="m-0 mb-3 type-meta text-subtle-foreground">{gaps.length === 1 ? '1 possible gap' : `${gaps.length} possible gaps`}</p>
      <ol role="list" className="m-0 grid list-none gap-0.5 p-0">
        {KINDS.map(({ kind, title }) => {
          const count = gaps.filter((g) => g.kind === kind).length
          return (
            <li key={kind}>
              <a href={`#kind-${kind}`} className="flex items-center gap-2.5 rounded-sm px-2 py-1.5 type-body no-underline transition-colors hover:bg-accent">
                <span className={cn('min-w-0 flex-1 truncate', count > 0 ? 'text-foreground' : 'text-subtle-foreground')}>{title}</span>
                {count > 0 && <span className="type-meta text-subtle-foreground tabular-nums">{count}</span>}
              </a>
            </li>
          )
        })}
        <li className="mt-2 border-t border-border pt-2">
          <a href="#stated" className="flex items-center rounded-sm px-2 py-1.5 type-body text-muted-foreground no-underline transition-colors hover:bg-accent">
            What each paper states
          </a>
        </li>
      </ol>
    </nav>
  )
}

function GapItem({ gap: g, papers, passages, letters, experimentLink }: { gap: Gap; papers: Papers; passages: Passages; letters: string[]; experimentLink: string }) {
  const [open, setOpen] = useState(false)
  const level = g.status as Level
  const flags = gapFlags(g, letters.length)
  return (
    <li className={cn('grid min-w-0 gap-3 border-l-2 pl-4', LEVELS[level].rule)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-2 type-meta text-foreground">
          <LevelMark level={level} />
          {LEVELS[level].label}
        </span>
        <PaperStrip involved={g.papers} all={letters} />
      </div>
      <h3 className="m-0 type-subheading text-foreground">{g.title}</h3>
      <p className="m-0 type-body leading-relaxed text-foreground">{g.description}</p>
      <p className="m-0 type-body leading-relaxed text-muted-foreground">
        <span className="font-semibold text-foreground">Why it was identified: </span>
        {g.rationale}
      </p>
      {g.research_question && (
        <p className="m-0 rounded-sm bg-muted px-3 py-2 type-body text-foreground">
          <span className="block type-meta text-subtle-foreground">A question to investigate</span>
          {g.research_question}
        </p>
      )}
      {flags.length > 0 && (
        <ul role="list" className="m-0 grid list-none gap-1 p-0">
          {flags.map((flag) => (
            <li key={flag} className="flex items-start gap-1.5 type-meta text-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              {flag}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn(
            'cursor-pointer rounded-xs px-1.5 py-0.5 text-left type-meta transition-colors',
            open ? cn(stage.bg, 'text-background') : cn(stage.tint, stage.text, 'hover:bg-stage-create/24'),
          )}
        >
          {open ? 'Hide evidence' : `Evidence: ${evidenceLabel(g, passages)}`}
        </button>
        {g.search_query && (
          <Link
            to={`/discovery?q=${encodeURIComponent(g.search_query)}`}
            className="inline-flex items-center gap-1 rounded-xs type-meta text-primary no-underline hover:underline"
          >
            <Telescope aria-hidden="true" className="size-3.5" /> Search the wider literature
          </Link>
        )}
        <Link to={experimentLink} className="inline-flex items-center gap-1 rounded-xs type-meta text-primary no-underline hover:underline">
          <FlaskConical aria-hidden="true" className="size-3.5" /> Plan an experiment
        </Link>
      </div>
      {open && <SideBySide gap={g} papers={papers} passages={passages} />}
    </li>
  )
}

/** The checks' findings about a shown gap, in words. */
function gapFlags(g: Gap, size: number): string[] {
  const flags: string[] = []
  const papers = (letters: string[]) => letters.map((l) => `Paper ${l}`).join(', ')
  if (g.adjustment?.reason === 'not_stated_in_cited_passages') {
    flags.push(
      `The model marked this as stated, but the cited passage of ${papers(g.adjustment.papers)} isn’t one where its analysis records it as stated, so it’s shown as a ${LEVELS[g.level].label.toLowerCase()}.`,
    )
  } else if (g.adjustment?.reason === 'one_paper_cited') {
    flags.push(`The model marked this as a pattern, but it cites only ${papers(g.adjustment.papers)}, so it’s shown as a hypothesis.`)
  } else if (g.adjustment?.reason === 'opportunity_is_hypothesis') {
    flags.push(`The model marked this as ${g.adjustment.from}; a research opportunity is always shown as a hypothesis.`)
  }
  if (g.speaks_for_all) {
    const cited = [...new Set(g.sources.map((s) => s.letter))]
    flags.push(`It describes all ${size} papers but cites ${cited.length === 1 ? 'only ' : ''}${papers(cited)}: what the others lack comes from their analyses, not their full text.`)
  }
  for (const phrase of g.miscounts) flags.push(`It says “${phrase}”, but ${size} papers were read.`)
  for (const phrase of g.overclaims) flags.push(`“${phrase}” claims more than ${size} papers can show.`)
  for (const n of g.unmatched_numbers) flags.push(`${n} isn’t in its cited passages: check it on the page.`)
  if (g.unmatched_quotes.length > 0) flags.push('A quotation isn’t in its cited passages: check it on the page.')
  return flags
}

/** "A p. 2; D pp. 4–5": the cited pages, per paper. */
function evidenceLabel(g: Gap, passages: Passages): string {
  const letters = [...new Set(g.sources.map((s) => s.letter))]
  return letters
    .map((letter) => {
      const pages = g.sources.filter((r) => r.letter === letter).map((r) => passages.get(`${r.letter}${r.number}`)?.page_label)
      return `${letter} ${[...new Set(pages)].join(', ')}`
    })
    .join('; ')
}

function PaperStrip({ involved, all }: { involved: string[]; all: string[] }) {
  return (
    <span className="flex shrink-0 flex-wrap gap-0.5" aria-label={`Papers ${involved.join(', ')}`} role="img">
      {all.map((letter) => (
        <PaperMark key={letter} letter={letter} active={involved.includes(letter)} />
      ))}
    </span>
  )
}

/** The cited passages of each paper, next to each other: where to check the gap. */
function SideBySide({ gap: g, papers, passages }: { gap: Gap; papers: Papers; passages: Passages }) {
  const letters = [...new Set(g.sources.map((s) => s.letter))]
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {letters.map((letter) => {
        const paper = papers.get(letter)
        const cited = g.sources.filter((r) => r.letter === letter).map((r) => passages.get(`${r.letter}${r.number}`)).filter((p) => p !== undefined)
        return (
          <div key={letter} className="grid min-w-0 content-start gap-2">
            <p className="m-0 flex min-w-0 items-center gap-2 type-meta text-muted-foreground">
              <PaperMark letter={letter} />
              <span className="min-w-0 truncate">{paper?.title}</span>
            </p>
            {cited.map((p) => (
              <Evidence key={p.number} passage={p} paperId={paper?.paper_id ?? ''} />
            ))}
          </div>
        )
      })}
    </div>
  )
}

function Evidence({ passage, paperId }: { passage: GapPassage; paperId: string }) {
  return (
    <div className="grid gap-2 rounded-sm border border-border bg-card p-3 shadow-[inset_3px_0_0_var(--highlight)]">
      <p className="m-0 type-meta text-muted-foreground">
        {passage.page_label}
        {passage.section && `, ${passage.section}`}
      </p>
      <p className="m-0 max-h-48 overflow-y-auto type-meta font-normal break-words text-muted-foreground">{passage.text}</p>
      <Link to={`/reader/${paperId}?page=${passage.start_page}`} className="justify-self-start rounded-xs type-meta text-primary no-underline hover:underline">
        Open page {passage.start_page} in the Reader
      </Link>
    </div>
  )
}

const PROBLEMS: Record<GapProblem, (g: Gap) => string> = {
  no_valid_sources: () => 'cites no passage that was given to the model',
  needs_two_papers: (g) =>
    `${g.kind === 'conflicting_findings' ? 'a conflict' : 'a repeated limitation'} needs evidence from two papers, and it cites only Paper ${g.sources[0]?.letter ?? '?'}`,
  named_paper_not_cited: (g) => `names Paper ${g.uncited_papers.join(', Paper ')} without citing it`,
}

function Unsupported({ gaps }: { gaps: Gap[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="grid max-w-reading gap-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1 justify-self-start rounded-xs text-left type-meta text-warning"
      >
        <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 transition-transform', !open && '-rotate-90')} />
        {gaps.length === 1 ? '1 suggestion failed' : `${gaps.length} suggestions failed`} the evidence checks, so {gaps.length === 1 ? 'it isn’t' : 'they aren’t'}{' '}
        shown as gaps
      </button>
      {open && (
        <ul role="list" className="m-0 grid list-none gap-2 border-l-2 border-warning/40 p-0 pl-3">
          {gaps.map((g, i) => (
            <li key={i} className="grid gap-0.5 type-meta text-subtle-foreground">
              <span className="font-semibold">{g.title}</span>
              <span>{g.description}</span>
              <span className="text-warning">{g.problems.map((p) => PROBLEMS[p](g)).join('; ')}.</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Each paper's own limitations and future work, as its analysis recorded them. No model synthesis. */
function StatedLayer({ analysis, papers, passages }: { analysis: GapAnalysis; papers: Papers; passages: Passages }) {
  return (
    <section id="stated" aria-labelledby="stated-title" className="grid scroll-mt-6 gap-3">
      <div className="grid max-w-reading gap-1">
        <h2 id="stated-title" className="m-0 type-heading text-foreground">
          What each paper states
        </h2>
        <p className="m-0 type-body text-muted-foreground">
          The limitations and future work each paper states, from its analysis, before any synthesis. Interpretations are left out.
        </p>
      </div>
      <div className="grid gap-px overflow-hidden rounded-md bg-border shadow-raised md:grid-cols-2 xl:grid-cols-3">
        {analysis.stated.map((s) => {
          const paper = papers.get(s.letter)
          const empty = s.limitations.length === 0 && s.future_directions.length === 0
          return (
            <div key={s.letter} className="grid min-w-0 content-start gap-3 bg-card p-4">
              <p className="m-0 flex items-start gap-2 type-meta text-muted-foreground">
                <PaperMark letter={s.letter} active={!empty} />
                <span className="line-clamp-2 min-w-0">{paper?.title}</span>
              </p>
              {empty ? (
                <p className="m-0 flex items-start gap-1.5 type-meta text-subtle-foreground">
                  <CircleDashed aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  No stated limitations or future work in the passages analyzed.
                </p>
              ) : (
                <>
                  <StatedGroup title="Limitations" items={s.limitations} letter={s.letter} paperId={paper?.paper_id ?? ''} passages={passages} />
                  <StatedGroup title="Future work" items={s.future_directions} letter={s.letter} paperId={paper?.paper_id ?? ''} passages={passages} />
                </>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function StatedGroup({ title, items, letter, paperId, passages }: { title: string; items: StatedItem[]; letter: string; paperId: string; passages: Passages }) {
  if (items.length === 0) return <p className="m-0 type-meta text-subtle-foreground">{title}: not found in the passages analyzed.</p>
  return (
    <div className="grid gap-1.5">
      <h3 className="m-0 type-meta text-subtle-foreground">{title}</h3>
      <ul role="list" className="m-0 grid list-none gap-2.5 p-0">
        {items.map((item, i) => (
          <StatedEntry key={i} item={item} letter={letter} paperId={paperId} passages={passages} />
        ))}
      </ul>
    </div>
  )
}

function StatedEntry({ item, letter, paperId, passages }: { item: StatedItem; letter: string; paperId: string; passages: Passages }) {
  const [open, setOpen] = useState<number | null>(null)
  const opened = open !== null ? passages.get(`${letter}${open}`) : undefined
  return (
    <li className="grid gap-2 type-meta font-normal text-foreground">
      <span>
        {item.label && <span className="mr-1 font-semibold">{item.label}.</span>}
        {item.text}
        {item.sources.map((n) => {
          const passage = passages.get(`${letter}${n}`)
          if (!passage) return null
          return (
            <button
              key={n}
              type="button"
              onClick={() => setOpen((current) => (current === n ? null : n))}
              aria-expanded={open === n}
              aria-label={`${passage.page_label}, Paper ${letter} evidence`} // starts with the visible text, so voice control finds it
              className={cn(
                'ml-1 inline-flex h-5 cursor-pointer items-center rounded-xs px-1.5 align-[0.05em] type-meta whitespace-nowrap tabular-nums transition-colors',
                open === n ? cn(stage.bg, 'text-background') : cn(stage.tint, stage.text, 'hover:bg-stage-create/24'),
              )}
            >
              {passage.page_label}
            </button>
          )
        })}
      </span>
      {opened && <Evidence passage={opened} paperId={paperId} />}
    </li>
  )
}

import { ChevronDown, CircleDashed, Equal, EqualNot, TriangleAlert, Zap } from 'lucide-react'
import { type CSSProperties, useState } from 'react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { ComparedPaper, ComparisonDimension, ComparisonPassage, ComparisonStatement, PaperComparison, StatementKind, StatementProblem } from './api'
import { PaperMark } from '@/components/PaperMark'

const stage = STAGE_STYLES.understand

type Passages = Map<string, ComparisonPassage> // "A3" → passage
type Papers = Map<string, ComparedPaper> // "A" → paper

const KINDS: { kind: StatementKind; title: string; icon: typeof Equal }[] = [
  { kind: 'conflict', title: 'Conflicting findings', icon: Zap },
  { kind: 'difference', title: 'Differences', icon: EqualNot },
  { kind: 'similarity', title: 'Similarities', icon: Equal },
]

/**
 * Eight dimensions across the papers. Per dimension: the model's comparison statements
 * that passed the evidence checks (conflicts first), then each paper's own analysis
 * items side by side, the evidence the comparison was made from.
 *
 * Missing information is shown as missing: a paper whose analysis found nothing for a
 * dimension has a "not found" cell, and is never part of a difference. Statements that
 * failed a check are kept out of the findings, behind a disclosure that says why.
 */
export function ComparisonView({ comparison }: { comparison: PaperComparison }) {
  const passages: Passages = new Map(
    Object.entries(comparison.passages).flatMap(([letter, ps]) => ps.map((p) => [`${letter}${p.number}`, p] as const)),
  )
  const papers: Papers = new Map(comparison.papers.map((p) => [p.letter, p]))
  return (
    <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
      <Ledger dimensions={comparison.dimensions} />
      <div className="grid min-w-0 gap-14">
        {comparison.dimensions.map((d) => (
          <Dimension key={d.key} dimension={d} papers={papers} passages={passages} />
        ))}
      </div>
    </div>
  )
}

function shownStatements(d: ComparisonDimension) {
  return d.statements.filter((s) => s.status !== 'unsupported')
}

/** The dimensions as a jump list, with how many supported statements of each kind they have. */
function Ledger({ dimensions }: { dimensions: ComparisonDimension[] }) {
  const conflicts = dimensions.reduce((n, d) => n + shownStatements(d).filter((s) => s.kind === 'conflict').length, 0)
  return (
    <nav aria-label="Dimensions compared" className="lg:sticky lg:top-6 lg:self-start">
      <p className="m-0 mb-3 type-meta text-subtle-foreground">
        {conflicts === 0 ? 'No conflicting findings' : conflicts === 1 ? '1 conflicting finding' : `${conflicts} conflicting findings`}
      </p>
      <ol role="list" className="m-0 grid list-none gap-0.5 p-0">
        {dimensions.map((d) => {
          const shown = shownStatements(d)
          const hasConflict = shown.some((s) => s.kind === 'conflict')
          return (
            <li key={d.key}>
              <a
                href={`#dimension-${d.key}`}
                className="flex items-center gap-2.5 rounded-sm px-2 py-1.5 type-body no-underline transition-colors hover:bg-accent"
              >
                <span role="img" aria-label={d.comparable ? 'Compared' : 'Not comparable'} className="grid size-3 shrink-0 place-items-center">
                  <span className={cn('size-2 rounded-full', d.comparable ? stage.bg : 'border border-subtle-foreground')} />
                </span>
                <span className={cn('min-w-0 flex-1 truncate', d.comparable ? 'text-foreground' : 'text-subtle-foreground')}>{d.title}</span>
                {hasConflict && <Zap aria-label="Has a conflicting finding" className="size-3.5 shrink-0 text-destructive" />}
                {shown.length > 0 && <span className="type-meta text-subtle-foreground tabular-nums">{shown.length}</span>}
              </a>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Dimension({ dimension: d, papers, passages }: { dimension: ComparisonDimension; papers: Papers; passages: Passages }) {
  const shown = shownStatements(d)
  const unsupported = d.statements.filter((s) => s.status === 'unsupported')
  const present = d.cells.filter((c) => c.status === 'found').map((c) => c.letter)
  const absent = d.cells.filter((c) => c.status === 'not_found').map((c) => c.letter)

  return (
    <section id={`dimension-${d.key}`} aria-labelledby={`dimension-${d.key}-title`} className="grid scroll-mt-6 gap-5">
      <h2 id={`dimension-${d.key}-title`} className="m-0 type-heading text-foreground">
        {d.title}
      </h2>

      {shown.length > 0 ? (
        <div className="grid max-w-reading gap-5">
          {KINDS.map(({ kind, title, icon: Icon }) => {
            const statements = shown.filter((s) => s.kind === kind)
            if (statements.length === 0) return null
            return (
              <div key={kind} className={cn('grid gap-3', kind === 'conflict' && 'border-l-2 border-destructive/50 pl-4')}>
                <h3 className={cn('m-0 flex items-center gap-1.5 type-subheading', kind === 'conflict' ? 'text-destructive' : 'text-muted-foreground')}>
                  <Icon aria-hidden="true" className="size-4" /> {title}
                </h3>
                <ul role="list" className="m-0 grid list-none gap-4 p-0">
                  {statements.map((s, i) => (
                    <Statement key={i} statement={s} papers={papers} passages={passages} all={d.cells.map((c) => c.letter)} />
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="m-0 flex max-w-reading items-start gap-2 rounded-sm border border-dashed border-border px-3 py-2.5 type-body text-muted-foreground">
          <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-subtle-foreground" />
          <span>{emptyReason(present, absent, d.title)}</span>
        </p>
      )}

      {unsupported.length > 0 && <Unsupported statements={unsupported} />}

      <Matrix dimension={d} papers={papers} passages={passages} />
    </section>
  )
}

function emptyReason(present: string[], absent: string[], title: string): string {
  const aspect = title.toLowerCase()
  if (present.length === 0) return `None of the papers' analyses found ${aspect}, so there's nothing to compare.`
  if (present.length === 1) return `Only Paper ${present[0]}'s analysis found ${aspect}, so there's nothing to compare. Missing information isn't counted as a difference.`
  return `No comparison that cites ${absent.length > 0 ? 'the papers that have it' : 'two papers'} was returned for ${aspect}. Each paper's own analysis is below.`
}

/** One comparison statement: which papers it involves, the claim, and the passages of each paper it rests on. */
function Statement({ statement: s, papers, passages, all }: { statement: ComparisonStatement; papers: Papers; passages: Passages; all: string[] }) {
  const [open, setOpen] = useState(false)
  const flags = [
    ...s.unmatched_numbers.map((n) => `${n} isn't in its cited passages`),
    ...(s.unmatched_quotes.length > 0 ? ['quotation not found in its cited passages'] : []),
  ]
  return (
    <li className="grid gap-2">
      <div className="flex items-start gap-3">
        <PaperStrip involved={s.papers} all={all} />
        <div className="grid min-w-0 flex-1 gap-2">
        <div className="type-body leading-relaxed text-foreground">
          {s.text}
          {s.status === 'inferred' && (
            <Badge className="ml-2 align-[0.1em]" title="The model's interpretation of the passages, not something the papers state">
              Interpretation
            </Badge>
          )}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className={cn(
              // Not inline-flex or nowrap: a long list of pages wraps (left-aligned) instead of running off narrow screens.
              'ml-2 cursor-pointer rounded-xs px-1.5 py-0.5 text-left type-meta transition-colors',
              open ? cn(stage.bg, 'text-background') : cn(stage.tint, stage.text, 'hover:bg-stage-understand/24'),
            )}
          >
            {open ? 'Hide evidence' : `Evidence: ${evidenceLabel(s, passages)}`}
          </button>
        </div>
        {flags.length > 0 && (
          <p className="m-0 flex items-start gap-1.5 type-meta text-warning">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            {flags.join('; ')}: check it on the page.
          </p>
        )}
        </div>
      </div>
      {open && <SideBySide statement={s} papers={papers} passages={passages} />}
    </li>
  )
}

/** "A p. 2, B p. 4–5": the cited pages, per paper. */
function evidenceLabel(s: ComparisonStatement, passages: Passages): string {
  return s.papers
    .map((letter) => {
      const pages = s.sources.filter((r) => r.letter === letter).map((r) => passages.get(`${r.letter}${r.number}`)?.page_label)
      return pages.length ? `${letter} ${[...new Set(pages)].join(', ')}` : null
    })
    .filter(Boolean)
    .join('; ')
}

/** Which of the compared papers a statement involves: filled letters; the others hollow. */
function PaperStrip({ involved, all }: { involved: string[]; all: string[] }) {
  return (
    <span className="mt-0.5 flex shrink-0 gap-0.5" aria-label={`Papers ${involved.join(', ')}`} role="img">
      {all.map((letter) => (
        <PaperMark key={letter} letter={letter} active={involved.includes(letter)} />
      ))}
    </span>
  )
}

/** The cited passages of each paper, next to each other: where to check the comparison. */
function SideBySide({ statement: s, papers, passages }: { statement: ComparisonStatement; papers: Papers; passages: Passages }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {s.papers.map((letter) => {
        const paper = papers.get(letter)
        const cited = s.sources.filter((r) => r.letter === letter).map((r) => passages.get(`${r.letter}${r.number}`)).filter((p) => p !== undefined)
        return (
          <div key={letter} className="grid content-start gap-2">
            <p className="m-0 flex items-center gap-2 type-meta text-muted-foreground">
              <PaperMark letter={letter} />
              <span className="min-w-0 truncate">{paper?.title}</span>
            </p>
            {cited.length === 0 ? (
              <p className="m-0 type-meta text-warning">No passage of this paper is cited.</p>
            ) : (
              cited.map((p) => <Evidence key={p.number} passage={p} paperId={paper?.paper_id ?? ''} />)
            )}
          </div>
        )
      })}
    </div>
  )
}

function Evidence({ passage, paperId }: { passage: ComparisonPassage; paperId: string }) {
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

/** Each paper's own analysis items for the dimension, side by side; "not found" where its analysis has none. */
function Matrix({ dimension: d, papers, passages }: { dimension: ComparisonDimension; papers: Papers; passages: Passages }) {
  return (
    <div className="grid gap-2">
      <h3 className="m-0 type-meta text-subtle-foreground">Each paper's analysis</h3>
      <div
        className="grid gap-px overflow-hidden rounded-md bg-border shadow-raised md:grid-cols-[repeat(var(--papers),minmax(0,1fr))]"
        style={{ '--papers': d.cells.length } as CSSProperties}
      >
        {d.cells.map((cell) => {
          const paper = papers.get(cell.letter)
          return (
            <div key={cell.letter} className="grid content-start gap-3 bg-card p-4">
              <p className="m-0 flex items-start gap-2 type-meta text-muted-foreground">
                <PaperMark letter={cell.letter} active={cell.status === 'found'} />
                <span className="line-clamp-2 min-w-0">{paper?.title}</span>
              </p>
              {cell.status === 'not_found' ? (
                <p className="m-0 flex items-start gap-1.5 type-meta text-subtle-foreground">
                  <CircleDashed aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  Not found in the passages analyzed.
                </p>
              ) : (
                <ul role="list" className="m-0 grid list-none gap-2.5 p-0">
                  {cell.items.map((item, i) => (
                    <CellItem key={i} item={item} letter={cell.letter} paperId={paper?.paper_id ?? ''} passages={passages} />
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function CellItem({
  item,
  letter,
  paperId,
  passages,
}: {
  item: ComparisonDimension['cells'][number]['items'][number]
  letter: string
  paperId: string
  passages: Passages
}) {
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
                open === n ? cn(stage.bg, 'text-background') : cn(stage.tint, stage.text, 'hover:bg-stage-understand/24'),
              )}
            >
              {passage.page_label}
            </button>
          )
        })}
        {item.status === 'inferred' && <Badge className="ml-1.5 align-[0.1em]">Interpretation</Badge>}
      </span>
      {item.unmatched_numbers.length > 0 && (
        <span className="flex items-start gap-1 text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
          {item.unmatched_numbers.join(', ')} not in its cited passage
        </span>
      )}
      {opened && <Evidence passage={opened} paperId={paperId} />}
    </li>
  )
}

const PROBLEMS: Record<StatementProblem, (s: ComparisonStatement) => string> = {
  no_valid_sources: () => 'cites no passage that was given to the model',
  one_paper_cited: (s) => `cites only Paper ${s.sources[0]?.letter ?? '?'}`,
  named_paper_not_cited: (s) => `names Paper ${s.uncited_papers.join(', Paper ')} without citing it`,
  paper_has_nothing_for_this_aspect: (s) => `Paper ${s.absent_papers.join(', Paper ')}'s analysis found nothing for this aspect`,
}

function Unsupported({ statements }: { statements: ComparisonStatement[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="grid max-w-reading gap-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1 justify-self-start rounded-xs type-meta text-warning"
      >
        <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform', !open && '-rotate-90')} />
        {statements.length === 1 ? '1 comparison failed' : `${statements.length} comparisons failed`} the evidence checks, so{' '}
        {statements.length === 1 ? "it isn't" : "they aren't"} shown as findings
      </button>
      {open && (
        <ul role="list" className="m-0 grid list-none gap-2 border-l-2 border-warning/40 p-0 pl-3">
          {statements.map((s, i) => (
            <li key={i} className="grid gap-0.5 type-meta text-subtle-foreground">
              <span>{s.text}</span>
              <span className="text-warning">{s.problems.map((p) => PROBLEMS[p](s)).join('; ')}.</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

import { ChevronDown, CircleDashed, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { AnalysisItem, AnalysisPassage, AnalysisSection, PaperAnalysis } from './api'

const stage = STAGE_STYLES.understand

/**
 * The ten aspects of one paper, each item with the passages it cites.
 *
 * What's shown as the paper's content: items with at least one real citation,
 * "stated" ones plainly and "inferred" ones marked as interpretation. Items citing
 * nothing real are kept out of the findings, behind a disclosure that says so.
 * A section with nothing found says "not found in the passages analyzed", never
 * "the paper doesn't say", because only part of the paper was read.
 */
export function AnalysisView({ analysis, after }: { analysis: PaperAnalysis; after?: React.ReactNode }) {
  const passages = new Map(analysis.passages.map((p) => [p.number, p]))
  return (
    <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
      <Ledger sections={analysis.sections} />
      <div className="grid min-w-0 max-w-reading gap-10">
        {analysis.sections.map((section) => (
          <Section key={section.key} section={section} passages={passages} paperId={analysis.paper_id} />
        ))}
        {after}
      </div>
    </div>
  )
}

/** The aspects at a glance, as a jump list: what this paper covers, before reading any of it. */
function Ledger({ sections }: { sections: AnalysisSection[] }) {
  const found = sections.filter((s) => s.status === 'found').length
  return (
    <nav aria-label="Aspects of the paper" className="lg:sticky lg:top-6 lg:self-start">
      <p className="m-0 mb-3 type-meta text-subtle-foreground">
        Found {found} of {sections.length} aspects
      </p>
      <ol role="list" className="m-0 grid list-none gap-0.5 p-0">
        {sections.map((section) => {
          const shown = section.items.filter((i) => i.status !== 'unsupported').length
          return (
            <li key={section.key}>
              <a
                href={`#aspect-${section.key}`}
                className="flex items-center gap-2.5 rounded-sm px-2 py-1.5 type-body no-underline transition-colors hover:bg-accent"
              >
                <StatusMark status={section.status} />
                <span className={cn('min-w-0 flex-1 truncate', section.status === 'found' ? 'text-foreground' : 'text-subtle-foreground')}>
                  {section.title}
                </span>
                {shown > 0 && <span className="type-meta text-subtle-foreground tabular-nums">{shown}</span>}
              </a>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function StatusMark({ status }: { status: AnalysisSection['status'] }) {
  const label = { found: 'Found', not_found: 'Not found', unsupported: 'No supported items' }[status]
  return (
    <span role="img" aria-label={label} className="grid size-3 shrink-0 place-items-center">
      {status === 'found' && <span className={cn('size-2 rounded-full', stage.bg)} />}
      {status === 'not_found' && <span className="size-2 rounded-full border border-subtle-foreground" />}
      {status === 'unsupported' && <TriangleAlert aria-hidden="true" className="size-3 text-warning" />}
    </span>
  )
}

function Section({ section, passages, paperId }: { section: AnalysisSection; passages: Map<number, AnalysisPassage>; paperId: string }) {
  const shown = section.items.filter((i) => i.status !== 'unsupported')
  const unsupported = section.items.filter((i) => i.status === 'unsupported')

  return (
    <section id={`aspect-${section.key}`} aria-labelledby={`aspect-${section.key}-title`} className="grid scroll-mt-6 gap-3">
      <h2 id={`aspect-${section.key}-title`} className="m-0 type-heading text-foreground">
        {section.title}
      </h2>

      {shown.length > 0 ? (
        <ul role="list" className="m-0 grid list-none gap-3 p-0">
          {shown.map((item, i) => (
            <Item key={i} item={item} passages={passages} paperId={paperId} />
          ))}
        </ul>
      ) : (
        <p className="m-0 flex items-start gap-2 rounded-sm border border-dashed border-border px-3 py-2.5 type-body text-muted-foreground">
          <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-subtle-foreground" />
          <span>
            Not found in the passages analyzed.
            {section.not_found && section.not_found !== 'Not found in the passages analyzed.' && (
              <span className="text-subtle-foreground"> The model noted: “{section.not_found}”</span>
            )}
          </span>
        </p>
      )}

      {unsupported.length > 0 && <Unsupported items={unsupported} />}
    </section>
  )
}

function Item({ item, passages, paperId }: { item: AnalysisItem; passages: Map<number, AnalysisPassage>; paperId: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const opened = open !== null ? passages.get(open) : undefined
  const where = item.sources.length === 1 ? `source ${item.sources[0]}` : 'its sources'
  const flags = [
    ...item.unmatched_numbers.map((n) => `${n} isn't in ${where}`),
    ...(item.unmatched_quotes.length > 0 ? [`quotation not found in ${where}`] : []),
    ...item.invalid_sources.map((n) => `[${n}] isn't a passage`),
  ]

  return (
    <li className="grid gap-2">
      <div className="type-body leading-relaxed text-foreground">
        {item.label && <span className="mr-1.5 font-semibold">{item.label}.</span>}
        {item.text}
        {item.sources.map((n) => {
          const passage = passages.get(n)
          if (!passage) return null
          return (
            <button
              key={n}
              type="button"
              onClick={() => setOpen((current) => (current === n ? null : n))}
              aria-expanded={open === n}
              aria-label={`Evidence ${n}, ${passage.page_label.replace('pp.', 'pages').replace('p.', 'page')}`}
              className={cn(
                'ml-1 inline-flex h-5 cursor-pointer items-center rounded-xs px-1.5 align-[0.08em] type-meta whitespace-nowrap tabular-nums transition-colors',
                open === n ? cn(stage.bg, 'text-background') : cn(stage.tint, stage.text, 'hover:bg-stage-understand/24'),
              )}
            >
              {passage.page_label}
            </button>
          )
        })}
        {item.status === 'inferred' && (
          <Badge className="ml-2 align-[0.1em]" title="The model's reading of the passages, not something the paper states">
            Interpretation
          </Badge>
        )}
      </div>
      {flags.length > 0 && (
        <p className="m-0 flex items-start gap-1.5 type-meta text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
          {flags.join('; ')}: check it on the page.
        </p>
      )}
      {opened && <Evidence passage={opened} paperId={paperId} />}
    </li>
  )
}

/** The cited passage itself, as extracted from the PDF, with a way to see it on the page. */
function Evidence({ passage, paperId }: { passage: AnalysisPassage; paperId: string }) {
  return (
    <div className="grid gap-2 rounded-sm border border-border bg-card p-3 shadow-[inset_3px_0_0_var(--highlight)]">
      <p className="m-0 type-meta text-muted-foreground">
        {passage.page_label}
        {passage.section && `, ${passage.section}`}
      </p>
      <p className="m-0 max-h-48 overflow-y-auto type-meta font-normal break-words text-muted-foreground">{passage.text}</p>
      <Link
        to={`/reader/${paperId}?page=${passage.start_page}`}
        className="justify-self-start rounded-xs type-meta text-primary no-underline hover:underline"
      >
        Open page {passage.start_page} in the Reader
      </Link>
    </div>
  )
}

function Unsupported({ items }: { items: AnalysisItem[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1 justify-self-start rounded-xs type-meta text-warning"
      >
        <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform', !open && '-rotate-90')} />
        {items.length === 1 ? '1 statement cited no passage' : `${items.length} statements cited no passage`}, so it isn't shown as a finding
      </button>
      {open && (
        <ul role="list" className="m-0 grid list-none gap-1.5 border-l-2 border-warning/40 p-0 pl-3">
          {items.map((item, i) => (
            <li key={i} className="type-meta text-subtle-foreground">
              {item.label && `${item.label}. `}
              {item.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

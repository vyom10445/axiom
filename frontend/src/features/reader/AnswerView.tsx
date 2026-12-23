import { ChevronDown, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { STAGE_STYLES } from '@/app/modules'
import { Badge } from '@/components/ui/badge'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { AnswerBlock, AnswerClaim, AnswerSource, PaperAnswer } from './api'

const stage = STAGE_STYLES.understand

/**
 * One answer, claim by claim, with its evidence.
 *
 * Every citation marker is a passage the server returned for this answer, opened at
 * its real PDF page. The UI never says a claim is verified: a marker means "the answer
 * says this comes from that passage". What's unsupported is marked in text, not just
 * color: a statement with no citation, a number or quotation missing from the passage
 * it cites, a citation to a passage that was never given.
 */
export function AnswerView({ answer, onOpenSource }: { answer: PaperAnswer; onOpenSource: (source: AnswerSource) => void }) {
  const [active, setActive] = useState<number | null>(null)
  const sources = new Map(answer.sources.map((s) => [s.number, s]))
  const cited = answer.sources.filter((s) => s.cited)
  const context = answer.sources.filter((s) => !s.cited)

  function open(number: number) {
    const source = sources.get(number)
    if (!source) return
    setActive(number)
    onOpenSource(source)
  }

  return (
    <div className="grid gap-4">
      <StatusLine answer={answer} />

      <div className="grid gap-2 type-body text-foreground">
        {groupBlocks(answer.blocks).map((group, i) =>
          group.kind === 'list' ? (
            <ul key={i} role="list" className="m-0 grid list-none gap-1.5 p-0">
              {group.blocks.map((block, j) => (
                <li key={j} className="flex gap-2" style={{ paddingLeft: `${block.depth * 1}rem` }}>
                  <span aria-hidden="true" className="shrink-0 text-subtle-foreground tabular-nums">
                    {block.number !== null ? `${block.number}.` : '–'}
                  </span>
                  <span className="min-w-0">
                    <Claims claims={block.claims} sources={sources} onOpen={open} />
                  </span>
                </li>
              ))}
            </ul>
          ) : group.block.type === 'heading' ? (
            <p key={i} className="m-0 mt-1 type-subheading text-foreground">
              <Claims claims={group.block.claims} sources={sources} onOpen={open} />
            </p>
          ) : (
            <p key={i} className="m-0">
              <Claims claims={group.block.claims} sources={sources} onOpen={open} />
            </p>
          ),
        )}
      </div>

      <Attribution answer={answer} />

      {cited.length > 0 && (
        <section aria-label="Cited passages" className="grid gap-2">
          <h4 className="m-0 type-meta text-subtle-foreground">{cited.length === 1 ? 'Cited passage' : `Cited passages (${cited.length})`}</h4>
          <ol role="list" className="m-0 grid list-none gap-2 p-0">
            {cited.map((source) => (
              <SourceCard key={source.number} source={source} active={active === source.number} onOpen={() => open(source.number)} />
            ))}
          </ol>
        </section>
      )}

      {context.length > 0 && <ContextPassages sources={context} onOpen={(source) => open(source.number)} />}
    </div>
  )
}

function StatusLine({ answer }: { answer: PaperAnswer }) {
  const badge = {
    answered: null,
    partial: <Badge variant="warning">Partly answered</Badge>,
    insufficient_evidence: <Badge>Not covered by this paper</Badge>,
    no_relevant_passages: <Badge>Not covered by this paper</Badge>,
  }[answer.status]
  if (!badge && !answer.truncated) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {badge}
      {answer.truncated && <Badge variant="warning">Cut off</Badge>}
    </div>
  )
}

function Claims({ claims, sources, onOpen }: { claims: AnswerClaim[]; sources: Map<number, AnswerSource>; onOpen: (n: number) => void }) {
  return claims.map((claim, i) => (
    <span key={i}>
      {i > 0 && ' '}
      <ClaimText claim={claim} />
      {claim.citations.map((n) => {
        const source = sources.get(n)
        return source ? <CitationMarker key={n} source={source} onOpen={() => onOpen(n)} /> : null
      })}
      <ClaimFlags claim={claim} />
    </span>
  ))
}

function ClaimText({ claim }: { claim: AnswerClaim }) {
  return (
    <span
      className={cn(
        claim.status === 'uncited' && 'underline decoration-warning/70 decoration-dotted underline-offset-4',
        claim.status === 'insufficient' && 'text-muted-foreground',
      )}
    >
      {withBold(claim.text)}
    </span>
  )
}

/** **bold** from the model's light markdown; everything else stays plain text (never HTML). */
function withBold(text: string): React.ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part))
}

function CitationMarker({ source, onOpen }: { source: AnswerSource; onOpen: () => void }) {
  const where = source.section ? `${source.page_label}, ${source.section}` : source.page_label
  return (
    <Tooltip label={`Source ${source.number}: ${where}`} side="top">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Source ${source.number}, ${source.page_label.replace('pp.', 'pages').replace('p.', 'page')}: go to the page`}
        className={cn(
          'ml-0.5 inline-flex h-4 min-w-4 cursor-pointer items-center justify-center rounded-xs px-1 align-[0.12em] type-meta leading-none tabular-nums',
          stage.tint,
          stage.text,
          'transition-colors hover:bg-stage-understand/24',
        )}
      >
        {source.number}
      </button>
    </Tooltip>
  )
}

function ClaimFlags({ claim }: { claim: AnswerClaim }) {
  const flags: string[] = []
  if (claim.status === 'uncited') flags.push('no source cited')
  const where = claim.citations.length === 1 ? `source ${claim.citations[0]}` : `sources ${claim.citations.join(', ')}`
  for (const value of claim.unmatched_numbers) flags.push(`${value} isn't in ${where}`)
  if (claim.unmatched_quotes.length > 0) flags.push(`quotation not found in ${where}`)
  for (const n of claim.invalid_citations) flags.push(`[${n}] isn't a source`)
  if (flags.length === 0) return null
  return (
    <span className="ml-1 inline-flex items-baseline gap-1 type-meta text-warning">
      <TriangleAlert aria-hidden="true" className="size-3 shrink-0 self-center" />
      {flags.join('; ')}
    </span>
  )
}

function Attribution({ answer }: { answer: PaperAnswer }) {
  const { claims, cited } = answer.attribution
  if (answer.status === 'no_relevant_passages') {
    return <p className="m-0 type-meta text-subtle-foreground">No passage in this paper was close enough to the question, so the AI wasn't asked.</p>
  }
  return (
    <div className="grid gap-1.5 border-t border-border pt-3">
      {claims > 0 && (
        <p className="m-0 type-meta text-subtle-foreground">
          {cited === claims ? `Every statement cites a passage (${claims}).` : `${cited} of ${claims} statements cite a passage.`} A citation shows where the
          answer says a statement comes from; it isn't checked to support it. Open the page to confirm.
        </p>
      )}
      {answer.notes.length > 0 && (
        <ul role="list" className="m-0 grid list-none gap-1 p-0">
          {answer.notes.map((note) => (
            <li key={note} className="flex gap-1.5 type-meta text-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              {note}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const EXCERPT = 240

function SourceCard({ source, active, onOpen }: { source: AnswerSource; active: boolean; onOpen: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  const long = source.text.length > EXCERPT
  const text = expanded || !long ? source.text : `${source.text.slice(0, EXCERPT).trimEnd()}…`

  return (
    <li
      ref={ref}
      className={cn(
        'grid gap-1.5 rounded-sm border border-border bg-card p-3 transition-shadow',
        active && 'shadow-[inset_3px_0_0_var(--highlight)]',
      )}
    >
      <button type="button" onClick={onOpen} className="flex min-w-0 cursor-pointer items-baseline gap-2 rounded-xs text-left">
        <span className={cn('inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-xs px-1 type-meta leading-none tabular-nums', stage.tint, stage.text)}>
          {source.number}
        </span>
        <span className="min-w-0 type-meta">
          <span className="text-primary hover:underline">{source.page_label}</span>
          {source.section && <span className="text-muted-foreground">, {source.section}</span>}
        </span>
      </button>
      {/* The passage as extracted from the PDF (verbatim, possibly shortened here): what the answer was given. */}
      <p className="m-0 type-meta font-normal break-words text-muted-foreground">{text}</p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          className="justify-self-start rounded-xs type-meta text-primary hover:underline"
        >
          {expanded ? 'Show less' : 'Show the whole passage'}
        </button>
      )}
    </li>
  )
}

/** Passages the model was given but didn't cite: context, never presented as citations. */
function ContextPassages({ sources, onOpen }: { sources: AnswerSource[]; onOpen: (source: AnswerSource) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1 justify-self-start rounded-xs type-meta text-subtle-foreground hover:text-foreground"
      >
        <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform', !open && '-rotate-90')} />
        {sources.length === 1 ? '1 more passage was given to the AI, not cited' : `${sources.length} more passages were given to the AI, not cited`}
      </button>
      {open && (
        <ul role="list" className="m-0 grid list-none gap-1 p-0 pl-4.5">
          {sources.map((source) => (
            <li key={source.number}>
              <button type="button" onClick={() => onOpen(source)} className="cursor-pointer rounded-xs text-left type-meta text-muted-foreground hover:text-foreground">
                <span className="text-primary hover:underline">{source.page_label}</span>
                {source.section && `, ${source.section}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Group = { kind: 'list'; blocks: AnswerBlock[] } | { kind: 'block'; block: AnswerBlock }

/** Consecutive list items form one list. */
function groupBlocks(blocks: AnswerBlock[]): Group[] {
  const groups: Group[] = []
  for (const block of blocks) {
    const last = groups.at(-1)
    if (block.type === 'list_item' && last?.kind === 'list') last.blocks.push(block)
    else if (block.type === 'list_item') groups.push({ kind: 'list', blocks: [block] })
    else groups.push({ kind: 'block', block })
  }
  return groups
}

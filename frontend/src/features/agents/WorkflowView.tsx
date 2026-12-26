import { AlertTriangle, CircleCheck, CircleDashed, CircleX, History, Loader2, type LucideIcon, Quote } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { PaperMark } from '@/components/PaperMark'
import { limitResetTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Passage, Sentence, Statement, Step, StepStatus, Synthesis, Workflow } from './api'
import { BASIS, plural, PROBLEM, STEP_STATUS, statementLabel } from './presentation'

const stage = STAGE_STYLES.orchestrate

/**
 * A workflow: the papers and the steps it walked, then (once complete) the synthesis.
 * Every sentence lists the statements it rests on; choosing one opens its evidence: the
 * statement, how it is known and the passages it cites, each linked to its page in the
 * Reader. Sentences that failed a check are kept apart, never shown as findings.
 */
export function WorkflowView({ workflow }: { workflow: Workflow }) {
  const synthesis = workflow.synthesis
  return (
    <div className="grid gap-10">
      <section aria-labelledby="run-title" className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <h2 id="run-title" className="sr-only">
          The run
        </h2>
        <Papers workflow={workflow} />
        <Steps steps={workflow.steps} />
      </section>
      {synthesis ? (
        <Result workflow={workflow} synthesis={synthesis} />
      ) : workflow.status === 'failed' ? (
        <p className="m-0 max-w-reading type-body text-muted-foreground">
          The workflow stopped before the synthesis. What finished is kept: resume it to continue at the step that failed.
        </p>
      ) : null}
    </div>
  )
}

function Papers({ workflow }: { workflow: Workflow }) {
  const synthesis = workflow.synthesis
  return (
    <div className="grid content-start gap-3">
      <h3 className="m-0 type-subheading text-foreground">Papers, in the order read</h3>
      <ol role="list" className="m-0 grid list-none gap-2.5 p-0">
        {workflow.papers.map((p) => {
          const involved = synthesis ? Object.values(synthesis.statements).filter((s) => s.papers.includes(p.letter)).length : null
          return (
            <li key={p.letter} className="flex items-start gap-2.5">
              <PaperMark letter={p.letter} className="mt-0.5" />
              <span className="grid min-w-0 gap-0.5">
                <Link to={`/intelligence/${p.paper_id}`} className="rounded-xs type-body text-foreground no-underline hover:underline">
                  {p.title}
                </Link>
                {involved !== null && (
                  <span className={cn('type-meta', involved ? 'text-subtle-foreground' : 'text-warning')}>
                    {involved
                      ? `${plural(involved, 'verified statement')} about it`
                      : 'No verified statement is about it, so the synthesis says nothing about this paper.'}
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

const STEP_ICON: Record<StepStatus, { icon: LucideIcon; className: string }> = {
  pending: { icon: CircleDashed, className: 'text-subtle-foreground' },
  running: { icon: Loader2, className: 'animate-spin text-primary motion-reduce:animate-none' },
  completed: { icon: CircleCheck, className: stage.text },
  skipped: { icon: History, className: stage.text },
  failed: { icon: CircleX, className: 'text-destructive' },
}

/** The graph's path, in order: a real sequence, so it's numbered and joined by a line. */
function Steps({ steps }: { steps: Step[] }) {
  return (
    <div className="grid content-start gap-3">
      <h3 className="m-0 type-subheading text-foreground">Steps</h3>
      <ol role="list" aria-label="Workflow steps" className="m-0 grid list-none p-0">
        {steps.map((step, i) => {
          const { icon: Icon, className } = STEP_ICON[step.status]
          const last = i === steps.length - 1
          return (
            <li key={step.key} data-step={step.kind} data-status={step.status} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3">
              <span className="relative flex justify-center">
                <Icon aria-hidden="true" className={cn('relative z-10 mt-0.5 size-5 bg-field', className)} />
                {!last && <span aria-hidden="true" className={cn('absolute top-6 bottom-0 w-px', step.status === 'completed' || step.status === 'skipped' ? stage.bg : 'bg-border')} />}
              </span>
              <div className={cn('grid min-w-0 gap-0.5', !last && 'pb-4')}>
                <p className="m-0 flex flex-wrap items-baseline gap-x-2 type-body">
                  {step.letter && <PaperMark letter={step.letter} className="translate-y-0.5" />}
                  <span title={step.letter ? step.title : undefined} className={cn('min-w-0', step.status === 'pending' ? 'text-muted-foreground' : 'text-foreground')}>
                    {step.letter ? `Analyze Paper ${step.letter}` : step.title}
                  </span>
                  <span className={cn('type-meta', step.status === 'failed' ? 'text-destructive' : 'text-subtle-foreground')}>{STEP_STATUS[step.status]}</span>
                </p>
                {step.detail && <p className="m-0 type-meta text-muted-foreground">{step.detail}</p>}
                {step.error && (
                  <p role="alert" className="m-0 type-meta text-destructive">
                    {step.error.message}
                    {step.error.code === 'daily_limit_reached' && ` That’s ${limitResetTime()} your time.`}
                    {step.error.retry_after && step.error.code !== 'daily_limit_reached' ? ` Try again in about ${Math.ceil(step.error.retry_after)} seconds.` : ''}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Result({ workflow, synthesis }: { workflow: Workflow; synthesis: Synthesis }) {
  const [selected, setSelected] = useState<string | null>(null)
  const evidence = useRef<HTMLElement>(null)
  const select = (id: string) => {
    setSelected(id || null)
    if (!id) return
    // Below 1280px the evidence is under the synthesis: bring it into view.
    if (!window.matchMedia('(min-width: 80rem)').matches) requestAnimationFrame(() => evidence.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  const supported = synthesis.sections.map((s) => ({ ...s, sentences: s.sentences.filter((x) => x.status === 'supported') }))
  const setAside = synthesis.sections.flatMap((s) => s.sentences.filter((x) => x.status === 'unsupported').map((x) => ({ section: s.title, sentence: x })))
  const excluded = Object.values(synthesis.coverage.excluded).reduce((a, b) => a + b, 0)

  return (
    <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
      <div className="grid min-w-0 gap-10">
        <section aria-labelledby="synthesis-title" className="grid max-w-reading gap-8">
          <div className="grid gap-2 border-t border-border pt-6">
            <h2 id="synthesis-title" className="m-0 type-heading text-foreground">
              Synthesis
            </h2>
            <p className="m-0 type-body text-muted-foreground">
              Written from {plural(synthesis.coverage.statements_supplied, 'statement')} that passed the earlier checks
              {excluded > 0 && ` (${excluded} that failed them were left out)`}. Each sentence cites the statements it rests on: choose one to see its passages. It
              describes these papers only, from the passages their analyses retrieved.
            </p>
          </div>
          {supported.map((section) => (
            <SynthesisSection key={section.key} title={section.title} sentences={section.sentences} selected={selected} onSelect={select} />
          ))}
        </section>

        <RecurringLimitations synthesis={synthesis} selected={selected} onSelect={select} />

        {setAside.length > 0 && (
          <details className="max-w-reading rounded-md border border-border p-4">
            <summary className="cursor-pointer type-body text-foreground">
              {plural(setAside.length, 'sentence')} set aside: they failed a check, so they aren’t part of the synthesis
            </summary>
            <ul role="list" className="m-0 mt-3 grid list-none gap-3 p-0">
              {setAside.map(({ section, sentence }, i) => (
                <li key={i} className="grid gap-0.5">
                  <span className="type-meta text-subtle-foreground">{section}</span>
                  <span className="type-body text-muted-foreground line-through decoration-subtle-foreground/60">{sentence.text}</span>
                  <span className="type-meta text-warning">
                    {sentence.problems.map((p) => PROBLEM[p]).join(' ')}
                    {sentence.invalid_statements.length > 0 && ` Unknown ids: ${sentence.invalid_statements.join(', ')}.`}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <p className="m-0 max-w-reading type-meta text-subtle-foreground">
          Written by {workflow.model ?? 'no model (nothing to synthesize)'}, {plural(workflow.llm_requests, 'AI request')} in this run (reused results cost none). Built on{' '}
          <Link to={`/intelligence/compare/${synthesis.sources.comparison_id}`} className="rounded-xs text-primary no-underline hover:underline">
            the comparison
          </Link>{' '}
          and{' '}
          <Link to={`/gaps/${synthesis.sources.gap_analysis_id}`} className="rounded-xs text-primary no-underline hover:underline">
            the gap analysis
          </Link>{' '}
          of these papers. Results can differ between runs.
        </p>
      </div>

      <aside ref={evidence} aria-label="Evidence" className="scroll-mt-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-14rem)] xl:overflow-y-auto">
        <Evidence synthesis={synthesis} id={selected} onSelect={select} />
      </aside>
    </div>
  )
}

function SynthesisSection({ title, sentences, selected, onSelect }: { title: string; sentences: Sentence[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <section className="grid gap-3">
      <h3 className="m-0 type-subheading text-foreground">{title}</h3>
      {sentences.length === 0 ? (
        <p className="m-0 type-body text-subtle-foreground">Nothing in the verified statements for this.</p>
      ) : (
        <ol role="list" className="m-0 grid list-none gap-3 p-0">
          {sentences.map((s, i) => (
            <li key={i} className="grid gap-1">
              <p className="m-0 type-body leading-relaxed text-foreground">
                {s.text}{' '}
                {s.basis && s.basis !== 'stated' && <span className="type-meta whitespace-nowrap text-muted-foreground">({BASIS[s.basis].label.toLowerCase()})</span>}{' '}
                <StatementRefs ids={s.statements} selected={selected} onSelect={onSelect} />
              </p>
              <Flags sentence={s} />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function StatementRefs({ ids, selected, onSelect }: { ids: string[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-baseline">
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          data-statement={id}
          aria-pressed={selected === id}
          aria-label={`Statement ${id}: show its evidence`}
          onClick={() => onSelect(id)}
          className={cn(
            'cursor-pointer rounded-xs px-1 font-mono text-xs leading-5 transition-colors',
            selected === id ? 'bg-primary text-primary-foreground' : cn(stage.tint, 'text-foreground hover:bg-accent'),
          )}
        >
          {id}
        </button>
      ))}
    </span>
  )
}

/** What the checks found in a supported sentence. Shown with it, never hidden. */
function Flags({ sentence }: { sentence: Sentence }) {
  const notes = [
    sentence.unmatched_numbers.length > 0 && `Numbers not in its evidence: ${sentence.unmatched_numbers.join(', ')}.`,
    sentence.unmatched_quotes.length > 0 && 'A quotation not found in its evidence.',
    sentence.overclaims.length > 0 && `Speaks beyond these papers (“${sentence.overclaims[0]}”).`,
    sentence.miscounts.length > 0 && `Counts the papers wrongly (“${sentence.miscounts[0]}”).`,
  ].filter(Boolean)
  if (notes.length === 0) return null
  return (
    <p className="m-0 flex items-start gap-1.5 type-meta text-warning">
      <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      {notes.join(' ')}
    </p>
  )
}

/** Built in code, not by the model: the shared limitations the gap analysis found, then each paper's own. */
function RecurringLimitations({ synthesis, selected, onSelect }: { synthesis: Synthesis; selected: string | null; onSelect: (id: string) => void }) {
  const { across_papers, by_paper } = synthesis.recurring_limitations
  return (
    <section aria-labelledby="limitations-title" className="grid max-w-reading gap-4 border-t border-border pt-6">
      <div className="grid gap-1">
        <h2 id="limitations-title" className="m-0 type-heading text-foreground">
          Recurring limitations
        </h2>
        <p className="m-0 type-meta text-subtle-foreground">Listed from the gap analysis and the papers’ analyses as they are, without the model’s wording.</p>
      </div>
      {across_papers.length > 0 ? (
        <ul role="list" className="m-0 grid list-none gap-2 p-0">
          {across_papers.map((id) => (
            <li key={id} className="type-body text-foreground">
              {synthesis.statements[id].text} <StatementRefs ids={[id]} selected={selected} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 type-body text-muted-foreground">The gap analysis found no limitation shared by two or more of these papers.</p>
      )}
      <dl className="m-0 grid gap-3">
        {synthesis.papers.map((p) => {
          const ids = by_paper[p.letter] ?? []
          return (
            <div key={p.letter} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5">
              <dt className="pt-0.5">
                <PaperMark letter={p.letter} />
                <span className="sr-only">Paper {p.letter}</span>
              </dt>
              <dd className="m-0 grid gap-1">
                {ids.length === 0 ? (
                  <span className="type-body text-subtle-foreground">Its analysis records no limitation in the passages analyzed.</span>
                ) : (
                  ids.map((id) => (
                    <span key={id} className="type-body text-foreground">
                      {synthesis.statements[id].text} <StatementRefs ids={[id]} selected={selected} onSelect={onSelect} />
                    </span>
                  ))
                )}
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

function Evidence({ synthesis, id, onSelect }: { synthesis: Synthesis; id: string | null; onSelect: (id: string) => void }) {
  const statement: Statement | undefined = id ? synthesis.statements[id] : undefined
  if (!id || !statement) {
    return (
      <EmptyState
        size="sm"
        icon={Quote}
        tone={stage.text}
        title="Evidence"
        description="Choose a statement id beside a sentence to see the statement, how it is known, and the passages of the papers it cites."
      />
    )
  }
  const papers = new Map(synthesis.papers.map((p) => [p.letter, p]))
  const passages = new Map(Object.entries(synthesis.passages).flatMap(([letter, ps]) => ps.map((p) => [`${letter}${p.number}`, p] as const)))
  const byPaper = new Map<string, Passage[]>()
  for (const ref of statement.sources) {
    const passage = passages.get(`${ref.letter}${ref.number}`)
    if (passage) byPaper.set(ref.letter, [...(byPaper.get(ref.letter) ?? []), passage])
  }
  return (
    <div className="grid gap-4 rounded-md bg-card p-4 shadow-raised" data-evidence={id}>
      <div className="grid gap-1">
        <p className="m-0 flex items-center justify-between gap-2 type-meta text-subtle-foreground">
          <span>
            <span className="font-mono text-foreground">{id}</span> {statementLabel(statement)}
          </span>
          <button type="button" onClick={() => onSelect('')} className="cursor-pointer rounded-xs text-muted-foreground hover:text-foreground hover:underline">
            Close
          </button>
        </p>
        <p className="m-0 type-meta text-muted-foreground">{statement.topic}</p>
      </div>
      <p className="m-0 type-body leading-relaxed text-foreground">{statement.text}</p>
      {statement.research_question && <p className="m-0 type-body text-muted-foreground">Question: {statement.research_question}</p>}
      <p className="m-0 type-meta text-muted-foreground">
        <span className="font-semibold text-foreground">{BASIS[statement.basis].label}.</span> {BASIS[statement.basis].description}
      </p>
      <div className="grid gap-4 border-t border-border pt-4">
        {[...byPaper.entries()].map(([letter, ps]) => {
          const paper = papers.get(letter)
          return (
            <div key={letter} className="grid gap-2">
              <p className="m-0 flex items-start gap-2 type-meta text-foreground">
                <PaperMark letter={letter} />
                <span className="min-w-0">{paper?.title ?? `Paper ${letter}`}</span>
              </p>
              {ps.map((p) => (
                <figure key={p.number} className={cn('m-0 grid gap-1 border-l-2 pl-3', 'border-stage-orchestrate')}>
                  <blockquote className="m-0 type-meta leading-relaxed text-muted-foreground">{p.text}</blockquote>
                  <figcaption className="flex flex-wrap items-center gap-x-2 type-meta">
                    {paper && (
                      <Link to={`/reader/${paper.paper_id}?page=${p.start_page}`} className="rounded-xs text-primary no-underline hover:underline">
                        Open {p.page_label} in the Reader
                      </Link>
                    )}
                    {p.section && <span className="text-subtle-foreground">{p.section}</span>}
                  </figcaption>
                </figure>
              ))}
            </div>
          )
        })}
        {byPaper.size === 0 && <p className="m-0 type-meta text-subtle-foreground">Its passages weren’t kept with the result.</p>}
      </div>
    </div>
  )
}

import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { type AnalysisLike, type Evidence, inlineName, namedMethods, recommendVisualizations, type Recommendation } from '@/app/visualization-concepts'
import { getVisualizationInfo, visualizationHref } from '@/app/visualizations'
import { cn } from '@/lib/utils'

const stage = STAGE_STYLES.create

const FIT_LABEL: Record<Recommendation['fit'], string> = {
  shows: 'Shows a method this paper uses',
  background: 'Background for this paper’s methods',
}

const NOT_A_REPRODUCTION =
  'These explain each idea on small, hand-set examples. None of them reproduces this paper’s model, data or results.'

/**
 * Visual Lab visualizations related to a paper, found in its stored analysis (no model request;
 * app/visualization-concepts.ts). Each says why: the concept, the analysis sentence it was found
 * in, and what the visualization does and doesn't show of it. `compact` is the Reader's panel.
 */
export function VisualizationRecommendations({ analysis, compact = false, whyHref }: { analysis: AnalysisLike; compact?: boolean; whyHref?: string }) {
  const recommendations = recommendVisualizations(analysis)
  const headingId = compact ? 'viz-recs-compact' : 'viz-recs'
  const ref = useRef<HTMLElement>(null)
  const { hash } = useLocation()
  // Arriving from the Reader's "Why each is suggested": the analysis loads after the route, so
  // the browser's own jump to #viz-recs has already happened (to nothing). Do it once it exists.
  useEffect(() => {
    if (!compact && hash === '#viz-recs') ref.current?.scrollIntoView({ block: 'start' })
  }, [compact, hash])

  if (recommendations.length === 0) {
    const named = namedMethods(analysis)
    return (
      <section ref={ref} id={compact ? undefined : 'viz-recs'} aria-labelledby={headingId} className={cn('grid scroll-mt-6 gap-2', compact ? 'border-t border-border pt-5' : '')}>
        <h3 id={headingId} className={cn('m-0 text-foreground', compact ? 'type-subheading' : 'type-heading')}>
          In the Visual Lab
        </h3>
        <p className="m-0 type-body text-muted-foreground">
          None of the Visual Lab’s visualizations shows this paper’s methods, so none is suggested.
          {named.length > 0 && ` The analysis names ${list(named.slice(0, 6))}${named.length > 6 ? ', and others' : ''}.`}
        </p>
        <Link to="/visual-lab" className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
          See all visualizations
        </Link>
      </section>
    )
  }

  if (compact) {
    return (
      <section aria-labelledby={headingId} className="grid gap-3 border-t border-border pt-5">
        <h3 id={headingId} className="m-0 type-subheading text-foreground">
          In the Visual Lab
        </h3>
        <ul className="m-0 grid list-none gap-3 p-0">
          {recommendations.map((rec) => {
            const info = getVisualizationInfo(rec.viz)
            return (
              <li key={rec.viz} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
                <VizIcon rec={rec} />
                <div className="grid gap-0.5">
                  <Link to={visualizationHref(rec.viz, rec.query)} className="justify-self-start rounded-xs type-body font-semibold text-primary no-underline hover:underline">
                    {info.title}
                  </Link>
                  <span className="type-meta text-subtle-foreground">{summaryLine(rec)}</span>
                </div>
              </li>
            )
          })}
        </ul>
        <p className="m-0 type-meta text-subtle-foreground">
          {NOT_A_REPRODUCTION}{' '}
          {whyHref && (
            <Link to={`${whyHref}#viz-recs`} className="rounded-xs text-primary no-underline hover:underline">
              Why each is suggested
            </Link>
          )}
        </p>
      </section>
    )
  }

  return (
    <section ref={ref} aria-labelledby={headingId} id="viz-recs" className="grid scroll-mt-6 gap-4">
      <div className="grid gap-1">
        <h3 id={headingId} className="m-0 type-heading text-foreground">
          In the Visual Lab
        </h3>
        <p className="m-0 type-body text-muted-foreground">
          Interactive explanations of methods found in this analysis. {NOT_A_REPRODUCTION}
        </p>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0">
        {recommendations.map((rec) => (
          <RecommendationCard key={rec.viz} rec={rec} />
        ))}
      </ul>
    </section>
  )
}

function RecommendationCard({ rec }: { rec: Recommendation }) {
  const info = getVisualizationInfo(rec.viz)
  return (
    <li className="grid gap-3 rounded-md border border-border bg-card p-4 shadow-raised">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3">
        <VizIcon rec={rec} />
        <div className="grid gap-0.5">
          <Link to={visualizationHref(rec.viz, rec.query)} className="justify-self-start rounded-xs type-subheading text-primary no-underline hover:underline">
            {info.title}
          </Link>
          <span className="type-meta text-subtle-foreground">{FIT_LABEL[rec.fit]}</span>
        </div>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0">
        {rec.concepts.map(({ concept, evidence }) => {
          const quote = evidence.find((e) => !e.baseline) ?? evidence[0]
          return (
            <li key={concept.id} className="grid gap-1 border-l-2 border-border pl-3">
              <span className="type-body font-semibold text-foreground">
                {concept.name}
                {concept.fit === 'background' && <span className="font-normal text-subtle-foreground">, background</span>}
              </span>
              <Quote evidence={quote} more={evidence.length - 1} />
              <p className="m-0 type-body text-muted-foreground">{concept.relation}</p>
            </li>
          )
        })}
      </ul>
    </li>
  )
}

function Quote({ evidence, more }: { evidence: Evidence; more: number }) {
  const at = evidence.text.indexOf(evidence.matched)
  return (
    <p className="m-0 type-meta text-subtle-foreground">
      {evidence.aspectTitle}
      {evidence.pages.length > 0 && `, ${evidence.pages.join(', ')}`}
      {evidence.status === 'inferred' && ' (the analysis’s reading, not stated by the paper)'}
      {evidence.baseline && ' (a model it compares against)'}: “
      <span className="text-muted-foreground">
        {at < 0 ? (
          evidence.text
        ) : (
          <>
            {evidence.text.slice(0, at)}
            <strong className="font-semibold text-foreground">{evidence.matched}</strong>
            {evidence.text.slice(at + evidence.matched.length)}
          </>
        )}
      </span>
      ”{more > 0 && ` And ${more} more mention${more === 1 ? '' : 's'}.`}
    </p>
  )
}

function VizIcon({ rec }: { rec: Recommendation }) {
  const Icon = getVisualizationInfo(rec.viz).icon
  return (
    <span aria-hidden="true" className={cn('grid size-8 place-items-center rounded-sm', stage.tint, stage.text)}>
      <Icon className="size-4" />
    </span>
  )
}

/** "Shows self-attention and multi-head attention; background for attention mechanisms". */
function summaryLine(rec: Recommendation): string {
  const direct = (m: Recommendation['concepts'][number]) => m.concept.fit === 'shows' && m.evidence.some((e) => !e.baseline)
  const name = (m: Recommendation['concepts'][number]) => inlineName(m.concept)
  const shows = rec.concepts.filter(direct).map(name)
  const background = rec.concepts.filter((m) => !direct(m)).map(name)
  const parts = [shows.length ? `Shows ${list(shows, 3)}` : '', background.length ? `${shows.length ? 'background' : 'Background'} for ${list(background, 3)}` : '']
  return parts.filter(Boolean).join('; ')
}

/** One line near the top of a long page, pointing down to the recommendations. Nothing when there are none. */
export function VisualizationRecommendationsPointer({ analysis }: { analysis: AnalysisLike }) {
  const count = recommendVisualizations(analysis).length
  if (count === 0) return null
  return (
    <p className="m-0 type-body text-muted-foreground">
      {count === 1 ? 'One Visual Lab visualization explains' : `${count} Visual Lab visualizations explain`} methods found in this analysis.{' '}
      <a href="#viz-recs" className="rounded-xs text-primary no-underline hover:underline">
        See {count === 1 ? 'it' : 'them'}
      </a>
    </p>
  )
}

/** "a", "a and b", "a, b and c" (with "and others" past `max`). */
function list(items: string[], max = Infinity): string {
  const shown = items.slice(0, max)
  const tail = items.length > max ? [...shown, 'others'] : shown
  return tail.length < 2 ? (tail[0] ?? '') : `${tail.slice(0, -1).join(', ')} and ${tail.at(-1)}`
}

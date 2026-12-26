import { useContext } from 'react'
import { Link } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { SessionContext } from '@/app/session-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { cn } from '@/lib/utils'
import { VizPreview } from './previews'
import { VISUALIZATIONS } from './registry'

const module = getModule('visual-lab')
const style = STAGE_STYLES[module.stage]

/**
 * /visual-lab: the visualizations, in reading order. The order is a real sequence (each
 * builds on the one before: descent trains the network, the network's layers make up
 * attention and the Transformer, which RAG puts to work), so the rows are numbered.
 */
export function VisualLabIndexPage() {
  useDocumentTitle(module.name)
  // Without the sidebar beside it, the page stands in the middle.
  const visitor = useContext(SessionContext) === null
  return (
    <DocumentLayout wide centered={visitor}>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', style.text)}>{getStage(module.stage).name}</span>}
        title={module.name}
        description="Interactive models of the ideas behind modern AI. Change a value and the picture is computed again from the formulas beside it, so what you see is what the math does."
      />
      <div className="@container">
        <ol className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
          {VISUALIZATIONS.map((viz, i) => {
            const Icon = viz.icon
            return (
              <li key={viz.id}>
                <Link to={`/visual-lab/${viz.id}`} className="grid grid-cols-[2rem_1fr] gap-x-4 px-4 py-5 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px] md:px-6 @min-[44rem]:grid-cols-[2rem_1fr_20rem] @min-[44rem]:gap-x-6 @min-[44rem]:py-6">
                  <span className="pt-0.5 font-display text-2xl leading-none font-semibold text-subtle-foreground tabular-nums">{i + 1}</span>
                  <span className="grid content-start gap-1.5">
                    <span className="flex items-center gap-2 type-heading text-foreground">
                      <Icon aria-hidden="true" className={cn('size-5 shrink-0', style.text)} />
                      {viz.title}
                    </span>
                    <span className="max-w-[34rem] type-body text-muted-foreground">{viz.summary}</span>
                    <span className="max-w-[34rem] type-meta text-subtle-foreground">You can change {viz.controls}.</span>
                  </span>
                  {/* Beside the words where there's room, under them on a phone. */}
                  <span className="col-start-2 mt-4 max-w-[20rem] @min-[44rem]:col-start-3 @min-[44rem]:row-start-1 @min-[44rem]:mt-0">
                    <VizPreview id={viz.id} />
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      </div>
      <p className="mt-6 mb-0 type-meta text-subtle-foreground">
        Planned for the Visual Lab: charts of results extracted across your papers, concept maps and method diagrams, trends over time, and figures exported for publication.
      </p>
    </DocumentLayout>
  )
}

import { Link } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { cn } from '@/lib/utils'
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
  return (
    <DocumentLayout>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', style.text)}>{getStage(module.stage).name}</span>}
        title={module.name}
        description="Interactive models of the ideas behind modern AI. Change a value and the picture is computed again from the formulas beside it, so what you see is what the math does."
      />
      <ol className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
        {VISUALIZATIONS.map((viz, i) => {
          const Icon = viz.icon
          return (
            <li key={viz.id}>
              <Link to={`/visual-lab/${viz.id}`} className="grid grid-cols-[2rem_1fr] gap-x-4 gap-y-1 px-4 py-4 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px] md:grid-cols-[2rem_2.5rem_1fr] md:px-5">
                <span className="row-span-3 pt-0.5 font-display text-2xl leading-none font-semibold text-subtle-foreground tabular-nums md:row-span-2">{i + 1}</span>
                <span aria-hidden="true" className={cn('hidden size-9 place-items-center rounded-sm bg-muted md:row-span-2 md:grid [&_svg]:size-5', style.text)}>
                  <Icon />
                </span>
                <span className="type-subheading text-foreground">{viz.title}</span>
                <span className="type-body text-muted-foreground md:col-start-3">{viz.summary}</span>
                <span className="type-meta text-subtle-foreground md:col-start-3">You can change {viz.controls}.</span>
              </Link>
            </li>
          )
        })}
      </ol>
      <p className="mt-6 mb-0 type-meta text-subtle-foreground">
        Planned for the Visual Lab: charts of results extracted across your papers, concept maps and method diagrams, trends over time, and figures exported for publication.
      </p>
    </DocumentLayout>
  )
}

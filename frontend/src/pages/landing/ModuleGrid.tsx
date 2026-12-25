import { lazy } from 'react'
import { Link } from 'react-router'
import { getModule } from '@/app/modules'
import { cn } from '@/lib/utils'
import { WhenNear } from './WhenNear'

const GraphPreview = lazy(() => import('./GraphPreview'))

/** One module: a link over the whole cell, its name and what it is for. A preview is a picture (inert). */
function ModuleCell({ id, text, className, children }: { id: string; text: string; className?: string; children?: React.ReactNode }) {
  const module = getModule(id)
  const Icon = module.icon
  return (
    <li className={cn('group relative grid min-w-0 overflow-hidden bg-background transition-[background-color,opacity] hover:bg-muted', children ? 'grid-rows-[1fr_auto]' : 'grid-cols-[auto_1fr] max-sm:col-span-2', className)}>
      {children ? (
        <div inert className="min-h-0 min-w-0">
          {children}
        </div>
      ) : (
        <Icon aria-hidden="true" className="mt-5.5 ml-5 size-5 text-muted-foreground transition-colors group-hover:text-foreground md:mt-6.5 md:ml-6" />
      )}
      <div className={cn('p-5 md:p-6', !children && 'pl-4 md:pl-4')}>
        <h3 className="m-0 text-lg font-medium">
          <Link to={module.path} className="text-foreground no-underline after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-4 focus-visible:after:outline-ring">
            {module.name}
          </Link>
        </h3>
        <p className="mt-1 mb-0 type-body text-pretty text-muted-foreground">{text}</p>
      </div>
    </li>
  )
}

/** The steps of a real workflow over four papers, 24 December 2026. */
const WORKFLOW = ['Analyze four papers', 'Compare their findings and methods', 'Find recurring limitations and gaps', 'Write the synthesis']

/** All ten modules in one hairline grid. Three show a piece of real output. */
export function ModuleGrid() {
  return (
    <ul role="list" className="m-0 grid list-none grid-cols-2 gap-px overflow-hidden rounded-lg bg-border p-0 shadow-raised dim-siblings lg:grid-cols-6">
      <ModuleCell id="graph" text="Papers joined only where one cites the other. This one was built from four." className="col-span-2 lg:col-span-4">
        <div data-surface="product" className="fade-out-b h-72 bg-transparent md:h-96">
          <WhenNear className="h-full">
            <GraphPreview />
          </WhenNear>
        </div>
      </ModuleCell>
      <ModuleCell id="gaps" text="What a set of papers leaves open, each gap labelled by how it is known." className="col-span-2">
        <blockquote className="m-0 p-5 md:p-6">
          <p className="m-0 font-gallery text-2xl text-pretty text-foreground lg:text-3xl">
            Can local and restricted attention mechanisms reduce computational complexity while maintaining translation and sequence transduction performance on large inputs?
          </p>
          <footer className="mt-4 type-body text-subtle-foreground">Stated in Attention Is All You Need, page 10</footer>
        </blockquote>
      </ModuleCell>
      <ModuleCell id="agents" text="One workflow carries a workspace’s papers to a cited synthesis." className="col-span-2 lg:col-span-3">
        <ol role="list" className="m-0 grid list-none gap-3.5 p-5 md:p-6">
          {WORKFLOW.map((step, i) => (
            <li key={step} className="relative flex items-center gap-3 type-lead text-foreground">
              {i < WORKFLOW.length - 1 && <span aria-hidden="true" className="absolute top-5 left-[3.5px] h-5.5 w-px bg-input" />}
              <span aria-hidden="true" className="size-2 rounded-full bg-muted-foreground" />
              {step}
            </li>
          ))}
        </ol>
      </ModuleCell>
      <ModuleCell id="visual-lab" text="Five explorations, from gradient descent to a whole Transformer, computed as you change them." className="col-span-2 lg:col-span-3">
        <AttentionRow />
      </ModuleCell>
      <ModuleCell id="discovery" text="Search OpenAlex and arXiv." className="lg:col-span-2" />
      <ModuleCell id="library" text="Every paper you keep, searchable." className="lg:col-span-2" />
      <ModuleCell id="reader" text="Read a PDF and ask it questions." className="lg:col-span-2" />
      <ModuleCell id="intelligence" text="Analyze a paper, or compare up to five." className="lg:col-span-2" />
      <ModuleCell id="experiment-lab" text="Record runs, or run a built-in template." className="lg:col-span-2" />
      <ModuleCell id="workspace" text="Group the papers of one project." className="lg:col-span-2" />
    </ul>
  )
}

function AttentionRow() {
  return (
    <div className="p-5 md:p-6">
      <WhenNear className="min-h-88 sm:min-h-44">
        <AttentionPreview />
      </WhenNear>
    </div>
  )
}
const AttentionPreview = lazy(() => import('./AttentionPreview'))

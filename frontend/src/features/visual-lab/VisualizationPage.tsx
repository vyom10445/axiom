import { ChartScatter } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { findVisualization, VISUALIZATIONS } from './registry'
import { VizProvider } from './VizProvider'

// One lazy component per visualization, created once at module level (a component created
// during render would remount, and lose its state, on every render).
const ELEMENTS = new Map(
  VISUALIZATIONS.map((v) => {
    const Viz = lazy(v.load)
    return [v.id, <Viz key={v.id} />] as const
  }),
)

/** /visual-lab/:vizId: one visualization in the canvas archetype. */
export function VisualizationPage() {
  const { vizId } = useParams()
  const entry = findVisualization(vizId)
  useDocumentTitle(entry ? `${entry.title} · Visual Lab` : 'Visual Lab')
  if (!entry) {
    return (
      <DocumentLayout>
        <EmptyState
          icon={ChartScatter}
          title="There’s no visualization here"
          description="The link may be mistyped. The Visual Lab lists every visualization there is."
          actions={
            <Button asChild variant="primary" size="sm">
              <Link to="/visual-lab">See all visualizations</Link>
            </Button>
          }
        />
      </DocumentLayout>
    )
  }
  return (
    <VizProvider key={entry.id} entry={entry}>
      <Suspense
        fallback={
          <div className="grid flex-1 place-items-center p-10" role="status">
            <span className="type-meta text-subtle-foreground">Loading the visualization</span>
          </div>
        }
      >
        {ELEMENTS.get(entry.id)}
      </Suspense>
    </VizProvider>
  )
}

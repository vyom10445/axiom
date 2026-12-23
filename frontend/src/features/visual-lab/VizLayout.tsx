import { ArrowLeft, ArrowRight, Link as LinkIcon, RotateCcw } from 'lucide-react'
import { Link } from 'react-router'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { CanvasLayout } from '@/layouts/CanvasLayout'
import { VISUALIZATIONS } from './registry'
import { useViz } from './viz-context'

/**
 * Every visualization's frame: the canvas archetype with a toolbar (back, title, copy a
 * link to this configuration, reset), the stage, and the inspector. Visualizations supply
 * only `stage` and `panel`.
 */
export function VizLayout({ stage, panel }: { stage: React.ReactNode; panel: React.ReactNode }) {
  const { entry, reset } = useViz()
  const toast = useToast()
  const index = VISUALIZATIONS.findIndex((v) => v.id === entry.id)
  const previous = VISUALIZATIONS[index - 1]
  const next = VISUALIZATIONS[index + 1]

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast({ title: 'Link copied', description: 'It opens this visualization with these settings.', tone: 'success' })
    } catch {
      toast({ title: 'Couldn’t copy the link', description: 'Copy it from the address bar instead.', tone: 'warning' })
    }
  }

  const toolbar = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 md:px-5">
      <Tooltip label="All visualizations">
        <Button asChild variant="ghost" size="icon-sm" aria-label="All visualizations">
          <Link to="/visual-lab">
            <ArrowLeft />
          </Link>
        </Button>
      </Tooltip>
      <h1 className="m-0 min-w-0 flex-1 truncate type-heading text-foreground">{entry.title}</h1>
      <span className="type-meta text-subtle-foreground tabular-nums">
        {index + 1} of {VISUALIZATIONS.length}
      </span>
      <Tooltip label="Copy a link to these settings">
        <Button variant="ghost" size="icon-sm" aria-label="Copy a link to these settings" onClick={copyLink}>
          <LinkIcon />
        </Button>
      </Tooltip>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          reset()
          toast({ title: 'Reset to the defaults' })
        }}
      >
        <RotateCcw /> Reset
      </Button>
    </div>
  )

  return (
    <CanvasLayout
      toolbar={toolbar}
      stage={stage}
      panelLabel={`${entry.title}: controls and explanation`}
      panel={
        <div className="grid gap-7 p-5">
          {panel}
          <nav aria-label="More visualizations" className="flex flex-wrap justify-between gap-3 border-t border-border pt-4">
            {previous ? (
              <Link to={`/visual-lab/${previous.id}`} className="flex items-center gap-1.5 rounded-xs type-meta text-primary no-underline hover:underline">
                <ArrowLeft className="size-3.5" /> {previous.title}
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link to={`/visual-lab/${next.id}`} className="flex items-center gap-1.5 rounded-xs type-meta text-primary no-underline hover:underline">
                {next.title} <ArrowRight className="size-3.5" />
              </Link>
            )}
          </nav>
        </div>
      }
    />
  )
}

/** A titled group of controls in the inspector. */
export function PanelSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4">
      <h2 className="m-0 type-meta text-subtle-foreground">{title}</h2>
      {children}
    </section>
  )
}

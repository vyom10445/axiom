import { Activity, FileText, FolderPlus, LayoutGrid, Search, Telescope, Upload, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { getModule, STAGE_STYLES } from '@/app/modules'
import { MOD_KEY, useCommandPalette } from '@/components/command/command-palette-context'
import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { ResearchMap } from '@/features/research-map/ResearchMap'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { cn } from '@/lib/utils'

function greeting(hour: number) {
  if (hour < 5) return 'Working late'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/** Each quick action goes to the module where that work happens. */
const QUICK_ACTIONS: { label: string; hint: string; moduleId: string; icon: LucideIcon }[] = [
  { label: 'Discover papers', hint: 'Search by topic or meaning', moduleId: 'discovery', icon: Telescope },
  { label: 'Upload a paper', hint: 'PDF, DOI, arXiv ID or BibTeX', moduleId: 'library', icon: Upload },
  { label: 'Create a workspace', hint: 'One home per research question', moduleId: 'workspace', icon: FolderPlus },
  { label: 'Explore Visual Lab', hint: 'Charts, diagrams and concept maps', moduleId: 'visual-lab', icon: LayoutGrid },
]

function SectionHeading({ id, title, description, action }: { id: string; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 id={id} className="m-0 type-heading text-foreground">
          {title}
        </h2>
        {description && <p className="m-0 mt-0.5 type-body text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}

/**
 * The dashboard: a greeting and command field, quick actions, how Axiom works
 * (the research map), and the user's research. Until the Library, Workspace and
 * activity data exist, those sections are honest empty states, not sample data.
 */
export function DashboardPage() {
  useDocumentTitle('Dashboard')
  const palette = useCommandPalette()
  const [now] = useState(() => new Date())

  return (
    <DocumentLayout wide>
      <header className="mb-10">
        <p className="m-0 mb-3 type-meta text-subtle-foreground">
          {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1 className="m-0 type-display text-foreground">{greeting(now.getHours())}</h1>
        <p className="mt-3 mb-0 max-w-reading type-lead text-muted-foreground">
          Ten modules for the whole research cycle, from the first search to evidence you can stand behind.
        </p>

        <button
          type="button"
          onClick={palette.open}
          aria-keyshortcuts="Control+K Meta+K"
          className="surface-interactive mt-7 flex h-12 w-full max-w-reading items-center gap-3 rounded-md px-4 type-lead text-subtle-foreground hover:text-foreground"
        >
          <Search aria-hidden="true" className="size-5 shrink-0" />
          <span className="flex-1 truncate text-left">Jump to a module or run a command</span>
          <Kbd className="hidden md:inline-flex">{MOD_KEY} K</Kbd>
        </button>
      </header>

      <section aria-labelledby="quick-title" className="mb-12">
        <h2 id="quick-title" className="sr-only">
          Quick actions
        </h2>
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
          {QUICK_ACTIONS.map(({ label, hint, moduleId, icon: Icon }) => {
            const module = getModule(moduleId)
            const style = STAGE_STYLES[module.stage]
            return (
              <li key={label}>
                <Link to={module.path} className="surface-interactive group flex items-center gap-3 rounded-md p-3 no-underline">
                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-sm transition-transform duration-200 group-hover:scale-105 [&_svg]:size-4', style.tint, style.text)}>
                    <Icon aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block type-subheading text-foreground">{label}</span>
                    <span className="block truncate type-meta font-normal text-subtle-foreground">{hint}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>

      <div className="mb-14">
        <ResearchMap />
      </div>

      <section aria-labelledby="research-title">
        <SectionHeading id="research-title" title="Your research" description="Papers, activity and workspaces appear here as you work." />
        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <section aria-labelledby="papers-title" className="grid content-start gap-3">
            <h3 id="papers-title" className="m-0 type-subheading text-muted-foreground">
              Recent papers
            </h3>
            <EmptyState
              size="sm"
              icon={FileText}
              tone={STAGE_STYLES.collect.text}
              preview="list"
              title="No papers yet"
              description="Papers you add to your library or open in the Reader will be listed here."
              actions={
                <>
                  <Button asChild size="sm" variant="primary">
                    <Link to="/discovery">Discover papers</Link>
                  </Button>
                  <Button asChild size="sm" variant="ghost">
                    <Link to="/library">Upload a paper</Link>
                  </Button>
                </>
              }
            />
          </section>

          <section aria-labelledby="activity-title" className="grid content-start gap-3">
            <h3 id="activity-title" className="m-0 type-subheading text-muted-foreground">
              Recent activity
            </h3>
            <EmptyState
              size="sm"
              icon={Activity}
              preview="timeline"
              title="Nothing has happened yet"
              description="Reading, notes, experiment runs and agent steps will form a timeline here."
            />
          </section>
        </div>

        <section aria-labelledby="workspaces-title" className="mt-4 grid gap-3">
          <h3 id="workspaces-title" className="m-0 type-subheading text-muted-foreground">
            Workspaces
          </h3>
          <EmptyState
            size="sm"
            icon={FolderPlus}
            tone={STAGE_STYLES.orchestrate.text}
            preview="tiles"
            title="No workspaces yet"
            description="A workspace gathers the sources, notes, experiments and agent runs for one research question. Shortcuts to yours will appear here."
            actions={
              <Button asChild size="sm" variant="secondary">
                <Link to="/workspace">Create a workspace</Link>
              </Button>
            }
          />
        </section>
      </section>
    </DocumentLayout>
  )
}

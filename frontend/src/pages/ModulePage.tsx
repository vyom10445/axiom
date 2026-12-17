import { Link } from 'react-router'
import { MODULE_CONTENT } from '@/app/module-content'
import { getConnections, getStage, LAYOUT_LABEL, STAGE_STYLES } from '@/app/modules'
import { ArchetypeBlueprint } from '@/components/ArchetypeBlueprint'
import { EmptyState } from '@/components/EmptyState'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { cn } from '@/lib/utils'
import type { ModuleDefinition } from '@/types/module'

function ConnectionList({ title, modules, empty }: { title: string; modules: ModuleDefinition[]; empty: string }) {
  return (
    <div>
      <h3 className="m-0 mb-2 type-meta text-subtle-foreground">{title}</h3>
      {modules.length === 0 ? (
        <p className="m-0 type-body text-muted-foreground">{empty}</p>
      ) : (
        <ul className="m-0 grid list-none gap-0.5 p-0">
          {modules.map((m) => (
            <li key={m.id}>
              <Link
                to={m.path}
                className="-mx-2 flex items-center gap-2.5 rounded-sm px-2 py-1.5 type-body text-foreground no-underline transition-colors hover:bg-accent"
              >
                <ModuleGlyph module={m} size="sm" />
                {m.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * The page every module shows until it's built: what it's for, an empty state
 * with its primary action, what it will do (from the product overview), its
 * planned layout, and how it connects to the other modules.
 * When a module is implemented, its route in app/router.tsx will point at the
 * module's own page in features/<module>/ instead.
 */
export function ModulePage({ module }: { module: ModuleDefinition }) {
  useDocumentTitle(module.name)
  const toast = useToast()
  const stage = getStage(module.stage)
  const style = STAGE_STYLES[module.stage]
  const content = MODULE_CONTENT[module.id]
  const { upstream, downstream } = getConnections(module.id)
  const layout = LAYOUT_LABEL[module.layout]
  const ActionIcon = content.action.icon

  // Actions are real buttons with honest feedback: they say the module isn't built yet.
  const notBuilt = () =>
    toast({
      title: `${content.action.label} isn't available yet`,
      description: `${module.name} is planned. This action arrives when the module is built.`,
    })

  return (
    <DocumentLayout wide>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={
          <span className="grid gap-0.5">
            <span className="flex items-center gap-2">
              <span className={cn('type-meta', style.text)}>{stage.name}</span>
              <Badge>Planned</Badge>
            </span>
            <span className="type-meta font-normal text-subtle-foreground">{stage.summary}</span>
          </span>
        }
        title={module.name}
        description={module.summary}
        actions={
          <Button variant="primary" onClick={notBuilt}>
            <ActionIcon /> {content.action.label}
          </Button>
        }
      />

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[1fr_17rem]">
        <div className="grid min-w-0 content-start gap-10">
          <EmptyState
            icon={ActionIcon}
            tone={style.text}
            title={content.empty.title}
            description={content.empty.body}
            preview={module.layout === 'canvas' ? 'tiles' : module.layout === 'console' ? 'timeline' : 'list'}
            actions={
              upstream[0] && (
                <Button asChild variant="secondary" size="sm">
                  <Link to={upstream[0].path}>Go to {upstream[0].name}</Link>
                </Button>
              )
            }
          />

          <section aria-labelledby="layout-title">
            <h2 id="layout-title" className="m-0 mb-1 type-heading text-foreground">
              Planned layout
            </h2>
            <p className="m-0 mb-4 type-body text-muted-foreground">
              <span className="font-semibold text-foreground">{layout.name}.</span> {layout.description}
            </p>
            <ArchetypeBlueprint layout={module.layout} stage={module.stage} />
          </section>
        </div>

        <aside className="grid content-start gap-8">
          <section aria-labelledby="capabilities-title">
            <h2 id="capabilities-title" className="m-0 mb-3 type-heading text-foreground">
              What you'll do here
            </h2>
            <ul className="m-0 grid list-none gap-2.5 p-0">
              {content.capabilities.map((c) => (
                <li key={c} className="flex gap-2.5 type-body text-muted-foreground">
                  <span aria-hidden="true" className={cn('mt-[7px] size-1.5 shrink-0 rounded-full', style.bg)} />
                  {c}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="connections-title" className="grid gap-5 border-t border-border pt-6">
            <h2 id="connections-title" className="m-0 type-heading text-foreground">
              Connections
            </h2>
            <ConnectionList title="Receives work from" modules={upstream} empty="This is where research starts." />
            <ConnectionList title="Sends work to" modules={downstream} empty="This is where everything comes together." />
            {module.id === 'agents' && (
              <p className="m-0 type-body text-muted-foreground">Agents can also act on every other module, with visible plans and approval points.</p>
            )}
          </section>
        </aside>
      </div>
    </DocumentLayout>
  )
}

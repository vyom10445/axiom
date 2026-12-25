import { LayoutDashboard } from 'lucide-react'
import { APP_HOME, MODULES, STAGE_STYLES, STAGES } from '@/app/modules'
import { cn } from '@/lib/utils'
import { NavItem } from './NavItem'

/** The primary navigation: Dashboard, then the ten modules grouped by research stage. */
export function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        <li>
          <NavItem to={APP_HOME} end icon={LayoutDashboard} onNavigate={onNavigate}>
            Dashboard
          </NavItem>
        </li>
      </ul>
      {STAGES.map((stage) => {
        const headingId = `nav-stage-${stage.id}`
        return (
          <section key={stage.id} aria-labelledby={headingId}>
            <h2 id={headingId} className="m-0 mb-1 flex items-center gap-2 px-2 type-meta text-subtle-foreground">
              <span aria-hidden="true" className={cn('size-1.5 rounded-full', STAGE_STYLES[stage.id].bg)} />
              {stage.name}
            </h2>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {MODULES.filter((m) => m.stage === stage.id).map((module) => (
                <li key={module.id}>
                  <NavItem to={module.path} icon={module.icon} stage={module.stage} onNavigate={onNavigate}>
                    {module.name}
                  </NavItem>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </nav>
  )
}

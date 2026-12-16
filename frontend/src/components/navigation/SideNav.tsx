import { LayoutDashboard } from 'lucide-react'
import { MODULES } from '@/app/modules'
import { NavItem } from './NavItem'

/** The primary navigation: Dashboard, then the ten modules from the registry. */
export function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main">
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        <li>
          <NavItem to="/" end icon={LayoutDashboard} onNavigate={onNavigate}>
            Dashboard
          </NavItem>
        </li>
      </ul>
      <h2 className="mt-5 mb-1.5 px-2.5 text-xs font-medium text-subtle-foreground">Modules</h2>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {MODULES.map((module) => (
          <li key={module.id}>
            <NavItem to={module.path} icon={module.icon} onNavigate={onNavigate}>
              {module.name}
            </NavItem>
          </li>
        ))}
      </ul>
    </nav>
  )
}

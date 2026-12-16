import { Link, NavLink, Outlet } from 'react-router'
import { MODULES } from '../app/modules'
import { SystemStatus } from '../features/system-status/SystemStatus'

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'nav-link active' : 'nav-link')

/** The application shell: persistent sidebar navigation, with the current page rendered in <Outlet />. */
export function AppLayout() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="sidebar-wordmark">
          Axiom
        </Link>

        <nav aria-label="Main">
          <ul className="nav-list">
            <li>
              {/* `end`: only active on exactly "/", not on every page */}
              <NavLink to="/" end className={navClass}>
                <span className="nav-number" aria-hidden="true">00</span>
                Dashboard
              </NavLink>
            </li>
            {MODULES.map((module) => (
              <li key={module.id}>
                <NavLink to={module.path} className={navClass}>
                  <span className="nav-number" aria-hidden="true">
                    {String(module.number).padStart(2, '0')}
                  </span>
                  {module.name}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <SystemStatus />
      </aside>

      <main className="content">
        <Outlet />
      </main>
    </div>
  )
}

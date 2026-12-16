import { Menu, X } from 'lucide-react'
import { useState } from 'react'
import { Link, Outlet } from 'react-router'
import { SideNav } from '@/components/navigation/SideNav'
import { Button } from '@/components/ui/button'
import { SystemStatus } from '@/features/system-status/SystemStatus'
import { cn } from '@/lib/utils'

function Wordmark() {
  return (
    <Link to="/" className="rounded-sm text-xl leading-none font-bold tracking-tight text-foreground no-underline">
      Axiom
    </Link>
  )
}

/**
 * The application shell. It owns only the navigation frame; the area inside
 * <Outlet /> belongs to the page, which picks its own layout archetype
 * (document, reader, canvas or console; see docs/DESIGN_SYSTEM.md).
 *
 * >= 768px: fixed sidebar. Below that: a top bar with a menu button that
 * discloses the same navigation.
 */
export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      {/* Small screens: top bar */}
      <header className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-border bg-background px-4 md:hidden">
        <Wordmark />
        <Button
          variant="ghost"
          size="icon"
          aria-expanded={menuOpen}
          aria-controls="app-sidebar"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X /> : <Menu />}
        </Button>
      </header>

      <aside
        id="app-sidebar"
        className={cn(
          'flex-col border-r border-border bg-background px-3 py-4',
          'md:sticky md:top-0 md:flex md:h-dvh md:overflow-y-auto',
          menuOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="mb-6 hidden px-2.5 md:block">
          <Wordmark />
        </div>
        <SideNav onNavigate={() => setMenuOpen(false)} />
        <div className="mt-auto pt-6">
          <SystemStatus />
        </div>
      </aside>

      <main className="min-w-0">
        <Outlet />
      </main>
    </div>
  )
}

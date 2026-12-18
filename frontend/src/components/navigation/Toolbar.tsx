import { ChevronRight, Moon, Search, Sun } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { getStage, MODULES, STAGE_STYLES } from '@/app/modules'
import { MOD_KEY, useCommandPalette } from '@/components/command/command-palette-context'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip } from '@/components/ui/tooltip'
import { useTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'

/** Where you are: Axiom › stage › module, derived from the URL and the module registry. */
function Breadcrumbs() {
  const { pathname } = useLocation()
  const module = MODULES.find((m) => pathname === m.path || pathname.startsWith(`${m.path}/`))

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="m-0 flex list-none items-center gap-1.5 p-0 type-body">
        <li>
          <Link to="/" className="rounded-xs text-muted-foreground no-underline hover:text-foreground">
            Axiom
          </Link>
        </li>
        {pathname === '/' && (
          <>
            <li aria-hidden="true" className="text-subtle-foreground [&_svg]:size-3.5">
              <ChevronRight />
            </li>
            <li aria-current="page" className="font-medium text-foreground">
              Dashboard
            </li>
          </>
        )}
        {module && (
          <>
            <li aria-hidden="true" className="text-subtle-foreground [&_svg]:size-3.5">
              <ChevronRight />
            </li>
            <li className="hidden items-center gap-1.5 text-muted-foreground sm:flex">
              <span aria-hidden="true" className={cn('size-1.5 rounded-full', STAGE_STYLES[module.stage].bg)} />
              {getStage(module.stage).name}
            </li>
            <li aria-hidden="true" className="hidden text-subtle-foreground sm:block [&_svg]:size-3.5">
              <ChevronRight />
            </li>
            {pathname === module.path ? (
              <li aria-current="page" className="truncate font-medium text-foreground">
                {module.name}
              </li>
            ) : (
              // Below the module's page (e.g. /workspace/:id) the module crumb leads back up.
              <li className="truncate">
                <Link to={module.path} className="rounded-xs font-medium text-muted-foreground no-underline hover:text-foreground">
                  {module.name}
                </Link>
              </li>
            )}
          </>
        )}
      </ol>
    </nav>
  )
}

/** The sheet's top bar: breadcrumbs on the left; search and theme on the right. */
export function Toolbar() {
  const { theme, toggleTheme } = useTheme()
  const palette = useCommandPalette()

  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4 md:px-5">
      <Breadcrumbs />
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="Search" aria-keyshortcuts="Control+K Meta+K" className="md:hidden" onClick={palette.open}>
          <Search />
        </Button>
        <Tooltip label={theme === 'dark' ? 'Light theme' : 'Dark theme'}>
          <Button variant="ghost" size="icon" aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
            {/* Keyed so the new icon turns in when the theme changes. */}
            <span key={theme} className="grid place-items-center motion-safe:animate-[pop-in_200ms_var(--ease-spring)]">
              {theme === 'dark' ? <Sun /> : <Moon />}
            </span>
          </Button>
        </Tooltip>
      </div>
    </div>
  )
}

/** The search field in the sidebar: looks like an input, opens the command palette. */
export function SearchTrigger() {
  const palette = useCommandPalette()
  return (
    <button
      type="button"
      onClick={palette.open}
      aria-keyshortcuts="Control+K Meta+K"
      className={cn(
        'surface-interactive flex h-8 w-full items-center gap-2 rounded-sm px-2.5 type-body text-subtle-foreground hover:text-foreground',
      )}
    >
      <Search aria-hidden="true" className="size-4 shrink-0" />
      <span className="flex-1 text-left">Search</span>
      <Kbd className="hidden md:inline-flex">{MOD_KEY} K</Kbd>
    </button>
  )
}

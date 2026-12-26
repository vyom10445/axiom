import { Menu, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigation } from 'react-router'
import { APP_HOME } from '@/app/modules'
import { Wordmark } from '@/components/brand/AxiomMark'
import { CommandPaletteProvider } from '@/components/command/CommandPalette'
import { Toaster } from '@/components/feedback/Toaster'
import { PageAnnouncer } from '@/components/navigation/PageAnnouncer'
import { ProfileMenu } from '@/components/navigation/ProfileMenu'
import { SideNav } from '@/components/navigation/SideNav'
import { SearchTrigger, Toolbar } from '@/components/navigation/Toolbar'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SystemStatus } from '@/features/system-status/SystemStatus'
import { cn } from '@/lib/utils'

/**
 * The application shell, built from planes:
 *
 *   chassis (bg-background)  the frame; navigation sits directly on it
 *   └─ sheet (bg-sheet-lit)  the working surface, inset, lit faintly from the top
 *      └─ raised (bg-card)   objects on the sheet: cards, the current nav item, inputs
 *         └─ overlay          the command palette, menus, tooltips, toasts
 *
 * It owns only this frame and the app-wide providers (command palette,
 * tooltips, toasts). The area inside <Outlet /> belongs to the page, which
 * picks its own layout archetype (document, reader, canvas or console).
 *
 * >= 768px: sidebar on the chassis, sheet inset by 8px. Below: a top bar with a
 * menu button, and the sheet fills the screen.
 */
export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const navigation = useNavigation()
  const scrollRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const shownPath = useRef(pathname)

  // The sheet scrolls, not the window, so the router's scroll restoration
  // doesn't reach it: start each page at the top ourselves.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    if (shownPath.current === pathname) return // the first page: the browser handles focus
    shownPath.current = pathname
    // The link that was followed may be gone or far away. Start the keyboard at the new page,
    // unless the page has already put the focus somewhere in itself.
    if (!mainRef.current?.contains(document.activeElement)) mainRef.current?.focus({ preventScroll: true })
  }, [pathname])

  // Escape closes the small-screen menu and returns to its button.
  useEffect(() => {
    if (!menuOpen) return
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [menuOpen])

  return (
    <TooltipProvider>
      <Toaster>
        <CommandPaletteProvider>
          <a
            href="#main"
            className="fixed top-2 left-2 z-50 -translate-y-16 rounded-sm bg-primary px-3 py-2 type-subheading text-primary-foreground no-underline transition-transform focus-visible:translate-y-0"
          >
            Skip to content
          </a>
          <PageAnnouncer />

          <div className="min-h-dvh md:grid md:h-dvh md:grid-cols-[15.5rem_1fr]">
            {/* Small screens: top bar */}
            <header className="sticky top-0 z-20 flex h-12 items-center justify-between bg-background px-4 md:hidden">
              <Link to={APP_HOME} className="rounded-sm no-underline">
                <Wordmark />
              </Link>
              <Button
                ref={menuButtonRef}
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
                'flex-col gap-5 bg-background px-3 pt-2 pb-3 md:flex md:h-dvh md:overflow-y-auto md:pt-4',
                menuOpen ? 'flex motion-safe:animate-[page-in_180ms_var(--ease-out)]' : 'hidden',
              )}
            >
              <Link to={APP_HOME} className="hidden w-fit rounded-sm px-2 no-underline md:block">
                <Wordmark />
              </Link>
              <SearchTrigger />
              <SideNav onNavigate={() => setMenuOpen(false)} />
              <div className="mt-auto grid grid-cols-1 gap-3 border-t border-border pt-3">
                <SystemStatus />
                <ProfileMenu />
              </div>
            </aside>

            {/* md:h-dvh + min-h-0: a grid item is at least as tall as its content by
                default, which would make the document scroll. Pinning it to the viewport
                makes the sheet's inner area the only scroll container. */}
            <div className="flex min-w-0 flex-col md:h-dvh md:min-h-0 md:py-2 md:pr-2">
              <main ref={mainRef} id="main" tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col overflow-clip bg-sheet-lit shadow-sheet focus:outline-none md:rounded-lg">
                {/* Route progress: shown while a lazily loaded page is fetched. */}
                <div aria-hidden="true" className={cn('absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden transition-opacity duration-300', navigation.state === 'loading' ? 'opacity-100' : 'opacity-0')}>
                  <div className="h-full w-2/5 bg-primary motion-safe:animate-[progress-sweep_1s_var(--ease-out)_infinite]" />
                </div>
                <Toolbar />
                <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
                  {/* Keyed by path: each page enters with a short fade and rise. A column
                      at least as tall as the sheet, so a full-height page (the Reader)
                      can fill it with flex-1; document pages just flow and scroll. */}
                  <div key={pathname} className="flex min-h-full flex-col motion-safe:animate-[page-in_220ms_var(--ease-out)]">
                    <Outlet />
                  </div>
                </div>
              </main>
            </div>
          </div>
        </CommandPaletteProvider>
      </Toaster>
    </TooltipProvider>
  )
}

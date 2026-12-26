import { useRef } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { SIGN_IN, SIGN_UP, withNext } from '@/app/session-path'
import { Wordmark } from '@/components/brand/AxiomMark'
import { Toaster } from '@/components/feedback/Toaster'
import { PageAnnouncer } from '@/components/navigation/PageAnnouncer'
import { ThemeToggle } from '@/components/navigation/ThemeToggle'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { usePageStart } from '@/hooks/usePageStart'
import { REPOSITORY } from '@/lib/links'

/**
 * The frame around a public app page (`handle: PUBLIC_PAGE` in router.tsx) for someone who
 * isn't signed in: the same sheet as AppLayout, without the parts that need an account. It
 * never calls the API.
 */
export function VisitorLayout() {
  const { pathname, search } = useLocation()
  const scrollRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  usePageStart(scrollRef, mainRef)

  return (
    <TooltipProvider>
      <Toaster>
        <a
          href="#main"
          className="fixed top-2 left-2 z-50 -translate-y-16 rounded-sm bg-primary px-3 py-2 type-subheading text-primary-foreground no-underline transition-transform focus-visible:translate-y-0"
        >
          Skip to content
        </a>
        <PageAnnouncer />
        <div className="flex h-dvh flex-col bg-background">
          <header className="flex h-14 shrink-0 items-center gap-2 px-4 md:px-5">
            <Link to="/" aria-label="Axiom, home" className="mr-auto rounded-sm no-underline">
              <Wordmark />
            </Link>
            <a href={REPOSITORY} className="mr-3 hidden rounded-xs type-body text-muted-foreground no-underline hover:text-foreground md:block">
              Source code
            </a>
            <ThemeToggle />
            {/* Too narrow for both: the sign-up page leads to signing in. */}
            <Button asChild variant="ghost" className="max-[26rem]:hidden">
              <Link to={withNext(SIGN_IN, pathname + search)}>Sign in</Link>
            </Button>
            <Button asChild>
              <Link to={withNext(SIGN_UP, pathname + search)}>Create account</Link>
            </Button>
          </header>
          <div className="flex min-h-0 flex-1 flex-col md:px-2 md:pb-2">
            <main ref={mainRef} id="main" tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col overflow-clip bg-sheet-lit shadow-sheet focus:outline-none md:rounded-lg">
              <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
                <div key={pathname} className="flex min-h-full flex-col motion-safe:animate-[page-in_220ms_var(--ease-out)]">
                  <Outlet />
                </div>
              </div>
            </main>
          </div>
        </div>
      </Toaster>
    </TooltipProvider>
  )
}

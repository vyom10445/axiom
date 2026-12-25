import { Tabs } from 'radix-ui'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { getModule } from '@/app/modules'
import { ResearchMap } from '@/features/research-map/ResearchMap'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import { ReaderDemo } from './ReaderDemo'

const DescentDemo = lazy(() => import('./DescentDemo'))

const PANELS = [
  {
    id: 'reader',
    label: 'Reader',
    icon: getModule('reader').icon,
    title: 'Attention Is All You Need',
    note: 'Real answers from Axiom about this paper, recorded so you can try them without an account. Choose a numbered marker to see its passage. In the app, it opens the PDF at that page.',
  },
  {
    id: 'map',
    label: 'Research map',
    icon: getModule('graph').icon,
    title: 'Research map',
    note: 'How the ten modules pass work to each other. Point at one to trace its links, or select it to open it.',
  },
  {
    id: 'visual-lab',
    label: 'Visual Lab',
    icon: getModule('visual-lab').icon,
    title: 'Gradient descent',
    note: 'Computed in your browser from the same code the app uses.',
  },
] as const

type PanelId = (typeof PANELS)[number]['id']

/** Where a window stands: the chosen one in front, the next to its right, the last to its left. */
const SLOTS = ['front', 'right', 'left'] as const

/**
 * Three working pieces of Axiom as a deck of windows with real depth (index.css, "The deck").
 *
 * The window in front is always flat: text stays sharp and pointer positions stay exact,
 * which SurfacePlot depends on. The depth is in what surrounds it. Below 1024px there is
 * no room for a deck, so only the chosen window is mounted.
 */
export function Showcase() {
  const [active, setActive] = useState<PanelId>('reader')
  const [leaving, setLeaving] = useState<PanelId | null>(null)
  const deck = useMediaQuery('(min-width: 64rem)')
  const idle = useIdle()
  const leanRef = useRef<HTMLDivElement>(null)
  const onPointerMove = useParallax(leanRef)
  const front = PANELS.findIndex((p) => p.id === active)

  function choose(id: PanelId) {
    if (id === active) return
    setLeaving(active)
    setActive(id)
  }

  return (
    <Tabs.Root value={active} onValueChange={(id) => choose(id as PanelId)} id="product" className="scroll-mt-20">
      <Tabs.List aria-label="Parts of Axiom to try" className="mb-3 flex gap-1 overflow-x-auto py-1">
        {PANELS.map(({ id, label, icon: Icon }) => (
          <Tabs.Trigger
            key={id}
            value={id}
            className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-sm px-3 type-body font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-offset-0 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-raised [&_svg]:size-4"
          >
            <Icon aria-hidden="true" className="max-sm:hidden" />
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>

      <div
        ref={leanRef}
        className="deck-lean grid"
        onPointerEnter={() => straighten(leanRef.current)}
        onFocus={() => straighten(leanRef.current)}
        onPointerMove={deck ? onPointerMove : undefined}
      >
        {PANELS.map(({ id, icon: Icon, title }, i) => {
          const isFront = id === active
          if (!deck && !isFront) return null
          return (
            // The click is a shortcut for the pointer. Keyboard and screen readers use the
            // tabs: a window at the back is inert.
            <div
              key={id}
              data-slot={SLOTS[(i - front + PANELS.length) % PANELS.length]}
              data-leaving={leaving === id && !isFront ? '' : undefined}
              data-parallax={isFront ? undefined : ''}
              onClick={isFront ? undefined : () => choose(id)}
              className="deck-window relative col-start-1 row-start-1 min-w-0"
            >
              <Tabs.Content
                value={id}
                forceMount={deck || undefined}
                inert={!isFront}
                tabIndex={-1}
                className="flex h-full flex-col overflow-hidden rounded-lg bg-sheet shadow-float"
              >
                <p className="m-0 flex items-center gap-2 border-b border-border px-4 py-2.5 type-meta text-muted-foreground [&_svg]:size-3.5">
                  <Icon aria-hidden="true" />
                  {title}
                </p>
                <div className={cn('grid min-w-0 flex-1', id === 'map' && 'content-center p-3 md:p-6')}>
                  {id === 'reader' && <ReaderDemo />}
                  {id === 'map' && <ResearchMap />}
                  {id === 'visual-lab' && (
                    <div className="min-h-[37rem] min-w-0">
                      {/* D3 comes with this one: fetched when the page is idle, or when chosen. */}
                      {(isFront || idle) && (
                        <Suspense fallback={null}>
                          <DescentDemo active={isFront} />
                        </Suspense>
                      )}
                    </div>
                  )}
                </div>
              </Tabs.Content>
              <span aria-hidden="true" className="deck-shade pointer-events-none absolute inset-0 rounded-lg bg-background" />
            </div>
          )
        })}
      </div>

      <p className="relative mt-8 mb-0 max-w-reading type-body text-pretty text-muted-foreground">{PANELS[front].note}</p>
    </Tabs.Root>
  )
}

const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The deck leans back at the top of the page and straightens as the page scrolls. If
 * someone reaches for it first, straighten it now, from wherever it is, and leave it so.
 */
function straighten(element: HTMLElement | null) {
  if (!element || 'straight' in element.dataset) return
  const from = getComputedStyle(element).transform
  element.dataset.straight = ''
  if (from !== 'none' && !prefersStill()) element.animate({ transform: [from, 'none'] }, { duration: 450, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
}

/**
 * Tells the layers marked `data-parallax` where the pointer is, from -1 to 1 on each axis,
 * at most once a frame. It writes two CSS properties instead of setting state, so React
 * doesn't render, and only the layers behind move.
 */
function useParallax(ref: React.RefObject<HTMLElement | null>) {
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return (event: React.PointerEvent) => {
    if (event.pointerType !== 'mouse' || prefersStill()) return
    const x = (event.clientX / window.innerWidth) * 2 - 1
    const y = (event.clientY / window.innerHeight) * 2 - 1
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      for (const layer of ref.current?.querySelectorAll<HTMLElement>('[data-parallax]') ?? []) {
        layer.style.setProperty('--px', x.toFixed(3))
        layer.style.setProperty('--py', y.toFixed(3))
      }
    })
  }
}

/** False until the browser has finished the page's first work. */
function useIdle() {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    // Safari has no requestIdleCallback.
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(() => setIdle(true), 1500)
      return () => clearTimeout(timer)
    }
    const id = requestIdleCallback(() => setIdle(true), { timeout: 4000 })
    return () => cancelIdleCallback(id)
  }, [])
  return idle
}

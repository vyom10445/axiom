import { CornerDownLeft } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { type FlowKey, getConnections, getModule, getStage, MODULE_FLOWS, MODULES, STAGE_STYLES, STAGES } from '@/app/modules'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import type { ModuleDefinition, StageId } from '@/types/module'

/*
 * The research map: Axiom's ten modules and the flows between them
 * (MODULE_FLOWS in app/modules.ts), drawn as an instrument. A planned flow is dashed
 * and never animates: nothing moves along it yet.
 *
 * Layout follows the product's own semantics:
 *  - Research Library is "the shared data foundation": a rail along the bottom.
 *  - AI Research Agents coordinate the others: a rail along the top.
 *  - The other eight modules sit between them on a column grid, left to right
 *    in the order work flows, banded by stage.
 * Edges are orthogonal routes with rounded corners (like a transit map), set
 * explicitly per edge so nothing overlaps or detours. The crossings the topology
 * forces (Experiments → Library, Intelligence → Agents) are drawn as bridges:
 * every edge has a casing in the surface color.
 *
 * Two layers share one coordinate space (VIEW_W × VIEW_H): an SVG for bands
 * and edges, and HTML buttons for nodes (real focus, crisp text). The
 * container keeps the same aspect ratio, so they always line up.
 *
 * Interaction: hover or focus previews a module (its connections light up and
 * a signal flows along them); click, Enter or Space selects it; Enter on the
 * selected module opens it (so does double-click); arrow keys move between
 * modules spatially; Escape clears the selection.
 */

const VIEW_W = 1040
const VIEW_H = 380
const NODE_W = 104
const NODE_H = 64
const RAIL = { top: [14, 50] as const, bottom: [330, 366] as const, x: [12, 1028] as const }

type Point = readonly [number, number]

/** Node centres (rails are handled separately). Rows: 118 / 190 / 262. */
const NODE_POS: Record<string, Point> = {
  discovery: [76, 190],
  reader: [224, 190],
  intelligence: [372, 262],
  graph: [520, 190],
  gaps: [668, 190],
  'experiment-lab': [816, 118],
  'visual-lab': [816, 262],
  workspace: [964, 190],
}

const RAIL_IDS = new Set(['agents', 'library'])

/** Waypoints for every flow, from port to port. Keys are "from>to". */
const ROUTES: Record<FlowKey, Point[]> = {
  'discovery>library': [[76, 222], [76, 330]],
  'library>reader': [[208, 330], [208, 222]],
  'reader>intelligence': [[240, 222], [240, 262], [320, 262]],
  'intelligence>library': [[372, 294], [372, 330]],
  'reader>graph': [[276, 190], [468, 190]],
  'intelligence>graph': [[424, 262], [496, 262], [496, 222]],
  'intelligence>gaps': [[424, 278], [668, 278], [668, 222]],
  'intelligence>visual-lab': [[408, 294], [408, 307], [816, 307], [816, 294]],
  'intelligence>agents': [[372, 230], [372, 50]],
  'gaps>agents': [[668, 158], [668, 50]],
  'graph>gaps': [[572, 190], [616, 190]],
  'gaps>experiment-lab': [[720, 190], [742, 190], [742, 118], [764, 118]],
  'gaps>visual-lab': [[720, 190], [742, 190], [742, 262], [764, 262]],
  'experiment-lab>agents': [[816, 86], [816, 50]],
  'experiment-lab>library': [[868, 118], [890, 118], [890, 330]],
  'visual-lab>workspace': [[868, 262], [964, 262], [964, 222]],
  'agents>workspace': [[964, 50], [964, 158]],
  'experiment-lab>workspace': [[868, 104], [934, 104], [934, 158]],
}

/** Where edges meet a rail ("taps"). */
const TAPS = { bottom: [76, 208, 372, 890], top: [372, 668, 816, 964] }

/** Stage bands between the rails. */
const BANDS: Record<StageId, [number, number]> = {
  collect: [12, 150],
  understand: [150, 594],
  create: [594, 902],
  orchestrate: [902, 1028],
}

/** An SVG path through the waypoints with rounded corners. */
function roundedPath(points: Point[], radius = 12) {
  let d = `M${points[0][0]} ${points[0][1]}`
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1]
    const [cx, cy] = points[i]
    const [nx, ny] = points[i + 1]
    const inLen = Math.hypot(cx - px, cy - py)
    const outLen = Math.hypot(nx - cx, ny - cy)
    const r = Math.min(radius, inLen / 2, outLen / 2)
    const sx = cx - ((cx - px) / inLen) * r
    const sy = cy - ((cy - py) / inLen) * r
    const ex = cx + ((nx - cx) / outLen) * r
    const ey = cy + ((ny - cy) / outLen) * r
    d += ` L${sx} ${sy} Q${cx} ${cy} ${ex} ${ey}`
  }
  const [lx, ly] = points[points.length - 1]
  return `${d} L${lx} ${ly}`
}

/** A small chevron at the end of an edge, pointing along its last segment. */
function arrowHead(points: Point[]) {
  const [x1, y1] = points[points.length - 2]
  const [x2, y2] = points[points.length - 1]
  return { x: x2, y: y2, angle: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI }
}

/** Where a module sits, for spatial keyboard navigation. Rails take the x of the current node. */
function positionOf(id: string, fromX: number): Point {
  if (id === 'agents') return [fromX, 32]
  if (id === 'library') return [fromX, 348]
  return NODE_POS[id]
}

const ARROW_KEYS: Record<string, Point> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }

/** The closest module in a direction: distance along it, penalizing drift across it. */
function nearestInDirection(fromId: string, [dx, dy]: Point, lastX: number) {
  const [fx, fy] = positionOf(fromId, lastX)
  let best: string | null = null
  let bestScore = Infinity
  for (const m of MODULES) {
    if (m.id === fromId) continue
    const [x, y] = positionOf(m.id, fx)
    const along = (x - fx) * dx + (y - fy) * dy
    if (along <= 8) continue
    const across = Math.abs((x - fx) * dy) + Math.abs((y - fy) * dx)
    const score = along + across * 2.5
    if (score < bestScore) {
      bestScore = score
      best = m.id
    }
  }
  return best
}

const pct = (v: number, of: number) => `${(v / of) * 100}%`

type NodeState = { selected: boolean; active: boolean; dim: boolean }

export function ResearchMap() {
  const navigate = useNavigate()
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [tabStop, setTabStop] = useState('discovery')
  // The x of the last non-rail node, so Down from a rail returns near where you were.
  const lastX = useRef(76)
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>())
  const readoutId = useId()

  // The draw-in animation plays once; after it, idle edges are plain strokes.
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setDrawn(true), 1600)
    return () => clearTimeout(timer)
  }, [])

  const activeId = hovered ?? focused ?? selected
  const linked = new Set<string>()
  if (activeId) {
    linked.add(activeId)
    for (const f of MODULE_FLOWS) {
      if (f.from === activeId) linked.add(f.to)
      if (f.to === activeId) linked.add(f.from)
    }
  }

  const stateOf = (id: string): NodeState => ({
    selected: selected === id,
    active: activeId === id,
    dim: activeId !== null && !linked.has(id),
  })

  function onNodeKeyDown(event: React.KeyboardEvent, id: string) {
    const direction = ARROW_KEYS[event.key]
    if (direction) {
      event.preventDefault()
      const next = nearestInDirection(id, direction, lastX.current)
      if (next) nodeRefs.current.get(next)?.focus()
    } else if (event.key === 'Escape' && selected) {
      event.preventDefault()
      setSelected(null)
    } else if (event.key === 'Enter' && selected === id) {
      event.preventDefault()
      navigate(getModule(id).path)
    }
  }

  const nodeProps = (id: string) => ({
    ref: (el: HTMLButtonElement | null) => {
      if (el) nodeRefs.current.set(id, el)
      else nodeRefs.current.delete(id)
    },
    // Roving tabindex: the map is one Tab stop; arrows move inside it.
    tabIndex: tabStop === id ? 0 : -1,
    'aria-pressed': selected === id,
    'aria-describedby': readoutId,
    onMouseEnter: () => setHovered(id),
    onMouseLeave: () => setHovered((h) => (h === id ? null : h)),
    onFocus: () => {
      setFocused(id)
      setTabStop(id)
      if (!RAIL_IDS.has(id)) lastX.current = NODE_POS[id][0]
    },
    onBlur: () => setFocused((f) => (f === id ? null : f)),
    onClick: () => setSelected(id),
    onDoubleClick: () => navigate(getModule(id).path),
    onKeyDown: (e: React.KeyboardEvent) => onNodeKeyDown(e, id),
  })

  const selectedModule = selected ? getModule(selected) : null

  return (
    <section aria-labelledby="map-title" className="overflow-hidden rounded-md bg-card shadow-raised">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border px-5 py-3.5">
        <div className="min-w-0">
          <h2 id="map-title" className="m-0 type-heading text-foreground">
            How Axiom works
          </h2>
          <p className="m-0 type-meta text-subtle-foreground">Work flows left to right. Dashed links are planned, not built.</p>
        </div>
        <ul aria-label="Stages" className="m-0 flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0">
          {STAGES.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5 type-meta text-muted-foreground">
              <span aria-hidden="true" className={cn('size-2 rounded-full', STAGE_STYLES[s.id].bg)} />
              {s.name}
            </li>
          ))}
        </ul>
      </header>

      {/* Wide screens: the map. */}
      <div className="hidden px-3 pt-3 pb-3 sm:block">
        <div
          role="group"
          aria-label="Research map. Arrow keys move between modules; Enter selects; Enter again opens."
          className="relative w-full"
          style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}
        >
          <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="absolute inset-0 size-full" aria-hidden="true">
            <defs>
              <pattern id="map-dots" width="20" height="20" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="0.9" className="fill-[color-mix(in_oklab,var(--ink)_12%,transparent)]" />
              </pattern>
            </defs>

            {/* Stage bands; the active module's band brightens. */}
            {STAGES.map((stage) => {
              const [x0, x1] = BANDS[stage.id]
              const isActiveStage = activeId !== null && !RAIL_IDS.has(activeId) && getModule(activeId).stage === stage.id
              return (
                <rect
                  key={stage.id}
                  x={x0 + 3}
                  y={60}
                  width={x1 - x0 - 6}
                  height={260}
                  rx={10}
                  className={cn('transition-opacity duration-300', STAGE_STYLES[stage.id].fill, isActiveStage ? 'opacity-[0.1]' : 'opacity-[0.045]')}
                />
              )
            })}
            <rect x={12} y={60} width={1016} height={260} fill="url(#map-dots)" />

            {/* Edges: casing first (makes the crossing a bridge), then stroke, then arrowhead. */}
            {MODULE_FLOWS.map((f, i) => {
              const points = ROUTES[`${f.from}>${f.to}` as FlowKey]
              const d = roundedPath(points)
              const lit = activeId !== null && (f.from === activeId || f.to === activeId)
              const dim = activeId !== null && !lit
              const color = lit
                ? STAGE_STYLES[getModule(activeId ?? f.from).stage].stroke
                : 'stroke-[color-mix(in_oklab,var(--ink)_32%,transparent)]'
              const head = arrowHead(points)
              return (
                <g key={`${f.from}-${f.to}`} className={cn('transition-opacity duration-200', dim && 'opacity-20')}>
                  <path d={d} fill="none" strokeWidth={7} strokeLinecap="round" className="stroke-card" />
                  {/* A solid line under the travelling signal, so a lit flow never looks planned. */}
                  {lit && !f.planned && <path d={d} fill="none" strokeWidth={2} strokeLinecap="round" className={cn(color, 'opacity-50')} />}
                  <path
                    d={d}
                    pathLength={f.planned ? undefined : 100}
                    fill="none"
                    strokeWidth={lit ? 2 : 1.5}
                    strokeLinecap="round"
                    className={cn(
                      color,
                      f.planned && '[stroke-dasharray:2_5]',
                      !f.planned && lit && '[stroke-dasharray:2.2_1.8] motion-safe:animate-[flow_1.1s_linear_infinite]',
                      !f.planned && !lit && !drawn && '[stroke-dasharray:100] motion-safe:animate-[draw-edge_800ms_var(--ease-out)_both]',
                    )}
                    style={{ animationDelay: lit || drawn ? undefined : `${120 + i * 50}ms` }}
                  />
                  <path
                    d="M-5 -3.5 L0 0 L-5 3.5"
                    transform={`translate(${head.x} ${head.y}) rotate(${head.angle})`}
                    fill="none"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={color}
                  />
                </g>
              )
            })}

            {TAPS.bottom.map((x) => (
              <circle key={`b${x}`} cx={x} cy={330} r={3} className="fill-stage-collect" />
            ))}
            {TAPS.top.map((x) => (
              <circle key={`t${x}`} cx={x} cy={50} r={3} className="fill-stage-orchestrate" />
            ))}
          </svg>

          <MapRail module={getModule('agents')} note="Runs analysis, comparison and gap finding as one workflow" placement="top" state={stateOf('agents')} {...nodeProps('agents')} />
          <MapRail module={getModule('library')} note="Your papers: the foundation the other modules build on" placement="bottom" state={stateOf('library')} {...nodeProps('library')} />
          {MODULES.filter((m) => !RAIL_IDS.has(m.id)).map((m, i) => (
            <MapNode key={m.id} module={m} index={i} state={stateOf(m.id)} {...nodeProps(m.id)} />
          ))}
        </div>
      </div>

      {/* Small screens: the same modules as a list. */}
      <ul className="m-0 grid list-none gap-0.5 px-2 py-2 sm:hidden">
        {MODULES.map((m) => (
          <li key={m.id}>
            <Link to={m.path} className="flex items-center gap-3 rounded-sm px-2 py-2 text-foreground no-underline transition-colors hover:bg-accent">
              <ModuleGlyph module={m} size="sm" />
              <span className="min-w-0">
                <span className="block type-subheading">{m.name}</span>
                <span className="block truncate type-meta text-muted-foreground">{m.summary}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <Readout id={readoutId} module={activeId ? getModule(activeId) : null} selected={selectedModule} onClear={() => setSelected(null)} />

      {/* Announce selections (not hovers) to screen readers. */}
      <p role="status" className="sr-only">
        {selectedModule ? `${selectedModule.name} selected. Press Enter to open it.` : ''}
      </p>
    </section>
  )
}

type NodeButtonProps = {
  module: ModuleDefinition
  state: NodeState
  ref: (el: HTMLButtonElement | null) => void
} & Omit<React.ComponentProps<'button'>, 'children' | 'ref'>

/** Shared look of a map button: raised, lifts on hover, ring when active, stronger when selected. */
function nodeClasses(module: ModuleDefinition, state: NodeState) {
  const style = STAGE_STYLES[module.stage]
  return cn(
    'surface-interactive absolute cursor-pointer rounded-md outline-offset-3 transition-[opacity,background-color,box-shadow,translate] duration-200',
    state.dim && 'opacity-35',
    state.selected ? cn('ring-2', style.ringStrong) : state.active && cn('ring-1', style.ring),
  )
}

function MapNode({ module, state, index, ...button }: NodeButtonProps & { index: number }) {
  const [x, y] = NODE_POS[module.id]
  return (
    <button
      type="button"
      // Holds the visible short name too, so voice control can find it by what it says.
      aria-label={module.name.includes(module.shortName) ? module.name : `${module.shortName}: ${module.name}`}
      className={cn(nodeClasses(module, state), 'flex flex-col items-center justify-center gap-1.5 px-1 motion-safe:animate-[rise-in_450ms_var(--ease-out)_both]')}
      style={{
        left: pct(x - NODE_W / 2, VIEW_W),
        top: pct(y - NODE_H / 2, VIEW_H),
        width: pct(NODE_W, VIEW_W),
        height: pct(NODE_H, VIEW_H),
        animationDelay: `${index * 40}ms`,
      }}
      {...button}
    >
      <Glyph module={module} />
      <span className={cn('max-w-full truncate type-meta transition-colors', state.active || state.selected ? 'text-foreground' : 'text-muted-foreground')}>
        {module.shortName}
      </span>
    </button>
  )
}

function MapRail({ module, note, placement, state, ...button }: NodeButtonProps & { note: string; placement: 'top' | 'bottom' }) {
  const [y0, y1] = placement === 'top' ? RAIL.top : RAIL.bottom
  return (
    <button
      type="button"
      className={cn(nodeClasses(module, state), 'flex items-center gap-2.5 px-2 text-left')}
      style={{ left: pct(RAIL.x[0], VIEW_W), width: pct(RAIL.x[1] - RAIL.x[0], VIEW_W), top: pct(y0, VIEW_H), height: pct(y1 - y0, VIEW_H) }}
      {...button}
    >
      <Glyph module={module} />
      <span className={cn('type-subheading transition-colors', state.active || state.selected ? 'text-foreground' : 'text-muted-foreground')}>{module.name}</span>
      <span className="hidden truncate type-meta text-subtle-foreground md:block">{note}</span>
    </button>
  )
}

/** The stage-tinted icon inside a node. */
function Glyph({ module }: { module: ModuleDefinition }) {
  const Icon = module.icon
  const style = STAGE_STYLES[module.stage]
  return (
    <span className={cn('grid size-6 shrink-0 place-items-center rounded-sm [&_svg]:size-3.5', style.tint, style.text)}>
      <Icon aria-hidden="true" />
    </span>
  )
}

/** The instrument's readout: the module under the pointer or focus, else the selected one. */
function Readout({
  id,
  module,
  selected,
  onClear,
}: {
  id: string
  module: ModuleDefinition | null
  selected: ModuleDefinition | null
  onClear: () => void
}) {
  return (
    <div id={id} className="hidden min-h-16 items-center gap-x-6 gap-y-2 border-t border-border bg-muted px-5 py-3 sm:flex">
      {module ? (
        <ReadoutDetails module={module} />
      ) : (
        <p className="m-0 flex flex-1 flex-wrap items-center gap-x-3 gap-y-1 type-body text-muted-foreground">
          Point at a module to trace its connections, or select one.
          <span className="flex items-center gap-1 type-meta text-subtle-foreground">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd> move <Kbd>Enter</Kbd> select
          </span>
        </p>
      )}
      {selected && (
        <div className="flex shrink-0 items-center gap-1.5 motion-safe:animate-[pop-in_140ms_var(--ease-out)]">
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear
          </Button>
          <Button asChild size="sm" variant="primary">
            <Link to={selected.path}>
              Open {selected.shortName} <CornerDownLeft />
            </Link>
          </Button>
        </div>
      )}
    </div>
  )
}

function ReadoutDetails({ module }: { module: ModuleDefinition }) {
  const { upstream, downstream } = getConnections(module.id)
  const names = (list: typeof upstream) => list.map((c) => (c.planned ? `${c.module.shortName} (planned)` : c.module.shortName)).join(', ')
  return (
    <>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex items-baseline gap-2">
          <span className="type-subheading text-foreground">{module.name}</span>
          <span className={cn('type-meta', STAGE_STYLES[module.stage].text)}>{getStage(module.stage).name}</span>
        </p>
        <p className="m-0 truncate type-body text-muted-foreground">{module.summary}</p>
      </div>
      <dl className="m-0 hidden grid-cols-[auto_1fr] gap-x-3 type-meta lg:grid">
        <dt className="text-subtle-foreground">From</dt>
        <dd className="m-0 text-foreground">{upstream.length ? names(upstream) : 'Where research starts'}</dd>
        <dt className="text-subtle-foreground">Feeds</dt>
        <dd className="m-0 text-foreground">
          {downstream.length ? names(downstream) : 'Where everything comes together'}
        </dd>
      </dl>
    </>
  )
}

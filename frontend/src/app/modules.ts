import {
  BookOpenText,
  ChartScatter,
  FlaskConical,
  FolderOpen,
  Layers,
  LibraryBig,
  Puzzle,
  Telescope,
  Waypoints,
  Workflow,
} from 'lucide-react'
import type { ModuleDefinition, ModuleFlow, StageDefinition, StageId } from '@/types/module'

/** The four stages of research work, in order. Navigation groups modules by them. */
export const STAGES: readonly StageDefinition[] = [
  { id: 'collect', name: 'Collect', summary: 'Find literature and keep it organized.' },
  { id: 'understand', name: 'Understand', summary: 'Read closely and see how the field fits together.' },
  { id: 'create', name: 'Create', summary: 'Find open problems, visualize ideas and test them.' },
  { id: 'orchestrate', name: 'Orchestrate', summary: 'Delegate work and bring everything together.' },
]

/**
 * The module registry: the single list of Axiom's ten modules.
 * The router, the navigation, the command palette and the research map
 * are all generated from it, so names, paths, icons, stages and
 * order are defined in exactly one place.
 */
export const MODULES: readonly ModuleDefinition[] = [
  { id: 'discovery', name: 'Research Discovery', shortName: 'Discovery', path: '/discovery', icon: Telescope, stage: 'collect', layout: 'document', summary: 'Find the right literature.' },
  { id: 'library', name: 'Research Library', shortName: 'Library', path: '/library', icon: LibraryBig, stage: 'collect', layout: 'document', summary: 'The organized collection of sources.' },
  { id: 'reader', name: 'Intelligent Reader', shortName: 'Reader', path: '/reader', icon: BookOpenText, stage: 'understand', layout: 'reader', summary: 'Read and understand a paper deeply.' },
  { id: 'intelligence', name: 'Research Intelligence', shortName: 'Intelligence', path: '/intelligence', icon: Layers, stage: 'understand', layout: 'document', summary: 'Understand a body of literature, not just one paper.' },
  { id: 'graph', name: 'Research Graph', shortName: 'Graph', path: '/graph', icon: Waypoints, stage: 'understand', layout: 'canvas', summary: 'See how research connects.' },
  { id: 'gaps', name: 'Research Gap Intelligence', shortName: 'Gaps', path: '/gaps', icon: Puzzle, stage: 'create', layout: 'document', summary: "Find what hasn't been done yet." },
  { id: 'visual-lab', name: 'Visual Lab', shortName: 'Visual Lab', path: '/visual-lab', icon: ChartScatter, stage: 'create', layout: 'canvas', summary: 'Think and communicate visually.' },
  { id: 'experiment-lab', name: 'Experiment Lab', shortName: 'Experiments', path: '/experiment-lab', icon: FlaskConical, stage: 'create', layout: 'console', summary: 'Turn ideas into evidence.' },
  { id: 'agents', name: 'AI Research Agents', shortName: 'Agents', path: '/agents', icon: Workflow, stage: 'orchestrate', layout: 'console', summary: 'Delegate multi-step research work.' },
  { id: 'workspace', name: 'Research Workspace', shortName: 'Workspace', path: '/workspace', icon: FolderOpen, stage: 'orchestrate', layout: 'document', summary: 'The home where everything comes together.' },
]

/**
 * How the modules connect. Each flow either works today, or is `planned`: in the vision
 * (docs/PRODUCT_OVERVIEW.md, "How the modules connect") with nothing behind it yet.
 * Remove `planned` only when the connection is built.
 */
const FLOWS = [
  { from: 'discovery', to: 'library' },
  { from: 'library', to: 'reader' },
  { from: 'reader', to: 'intelligence' },
  { from: 'intelligence', to: 'library' },
  { from: 'reader', to: 'graph' },
  { from: 'intelligence', to: 'graph' },
  { from: 'intelligence', to: 'gaps' }, // gaps are found from the stored analyses
  { from: 'intelligence', to: 'visual-lab' }, // an analysis suggests visualizations
  { from: 'intelligence', to: 'agents' }, // the workflow builds on analyses and a comparison…
  { from: 'gaps', to: 'agents' }, // …and on a gap analysis
  { from: 'graph', to: 'gaps' },
  { from: 'gaps', to: 'experiment-lab' }, // a gap becomes a draft experiment
  { from: 'experiment-lab', to: 'library' },
  { from: 'gaps', to: 'visual-lab', planned: true },
  { from: 'experiment-lab', to: 'agents', planned: true },
  { from: 'visual-lab', to: 'workspace', planned: true },
  { from: 'agents', to: 'workspace' },
  { from: 'experiment-lab', to: 'workspace' }, // a workspace lists its experiments
] as const satisfies readonly ModuleFlow[]

export const MODULE_FLOWS: readonly ModuleFlow[] = FLOWS

type KeyOf<F> = F extends { from: infer A extends string; to: infer B extends string } ? `${A}>${B}` : never
/** "from>to" of every flow. The research map draws one route per key, so a flow without one doesn't compile. */
export type FlowKey = KeyOf<(typeof FLOWS)[number]>

/** The dashboard. `/` is the public landing page. */
export const APP_HOME = '/app'

const byId = new Map(MODULES.map((m) => [m.id, m]))

export function getModule(id: string): ModuleDefinition {
  const module = byId.get(id)
  if (!module) throw new Error(`Unknown module "${id}"`)
  return module
}

export function getStage(id: StageId): StageDefinition {
  return STAGES.find((s) => s.id === id)!
}

/** The modules that feed into `id`, and the ones it feeds; each says whether that's only planned. */
export function getConnections(id: string) {
  const end = (moduleId: string, planned = false) => ({ module: getModule(moduleId), planned })
  return {
    upstream: MODULE_FLOWS.filter((f) => f.to === id).map((f) => end(f.from, f.planned)),
    downstream: MODULE_FLOWS.filter((f) => f.from === id).map((f) => end(f.to, f.planned)),
  }
}

/**
 * Tailwind class names per stage. Written out in full (not built from strings)
 * so Tailwind's scanner sees them.
 */
export const STAGE_STYLES: Record<StageId, { text: string; bg: string; tint: string; ring: string; stroke: string; fill: string; ringStrong: string }> = {
  collect: { text: 'text-stage-collect', bg: 'bg-stage-collect', tint: 'bg-stage-collect/12', ring: 'ring-stage-collect/30', stroke: 'stroke-stage-collect', fill: 'fill-stage-collect', ringStrong: 'ring-stage-collect/70' },
  understand: { text: 'text-stage-understand', bg: 'bg-stage-understand', tint: 'bg-stage-understand/12', ring: 'ring-stage-understand/30', stroke: 'stroke-stage-understand', fill: 'fill-stage-understand', ringStrong: 'ring-stage-understand/70' },
  create: { text: 'text-stage-create', bg: 'bg-stage-create', tint: 'bg-stage-create/12', ring: 'ring-stage-create/30', stroke: 'stroke-stage-create', fill: 'fill-stage-create', ringStrong: 'ring-stage-create/70' },
  orchestrate: { text: 'text-stage-orchestrate', bg: 'bg-stage-orchestrate', tint: 'bg-stage-orchestrate/12', ring: 'ring-stage-orchestrate/30', stroke: 'stroke-stage-orchestrate', fill: 'fill-stage-orchestrate', ringStrong: 'ring-stage-orchestrate/70' },
}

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
import type { ModuleDefinition } from '@/types/module'

/**
 * The module registry: the single list of Axiom's ten modules.
 * The router, the sidebar navigation and the dashboard are all generated from
 * it, so names, paths, icons and order are defined in exactly one place.
 */
export const MODULES: readonly ModuleDefinition[] = [
  { id: 'discovery', name: 'Research Discovery', path: '/discovery', icon: Telescope, layout: 'document', summary: 'Find the right literature.' },
  { id: 'library', name: 'Research Library', path: '/library', icon: LibraryBig, layout: 'document', summary: 'The organized collection of sources.' },
  { id: 'reader', name: 'Intelligent Reader', path: '/reader', icon: BookOpenText, layout: 'reader', summary: 'Read and understand a paper deeply.' },
  { id: 'intelligence', name: 'Research Intelligence', path: '/intelligence', icon: Layers, layout: 'document', summary: 'Understand a body of literature, not just one paper.' },
  { id: 'graph', name: 'Research Graph', path: '/graph', icon: Waypoints, layout: 'canvas', summary: 'See how research connects.' },
  { id: 'gaps', name: 'Research Gap Intelligence', path: '/gaps', icon: Puzzle, layout: 'document', summary: "Find what hasn't been done yet." },
  { id: 'visual-lab', name: 'Visual Lab', path: '/visual-lab', icon: ChartScatter, layout: 'canvas', summary: 'Think and communicate visually.' },
  { id: 'experiment-lab', name: 'Experiment Lab', path: '/experiment-lab', icon: FlaskConical, layout: 'console', summary: 'Turn ideas into evidence.' },
  { id: 'agents', name: 'AI Research Agents', path: '/agents', icon: Workflow, layout: 'console', summary: 'Delegate multi-step research work.' },
  { id: 'workspace', name: 'Research Workspace', path: '/workspace', icon: FolderOpen, layout: 'document', summary: 'The home where everything comes together.' },
]

import type { ModuleDefinition } from '../types/module'

/**
 * The module registry: the single list of Axiom's ten modules.
 * The router, the sidebar navigation and the dashboard are all generated from
 * it, so names, paths and order are defined in exactly one place.
 */
export const MODULES: readonly ModuleDefinition[] = [
  { id: 'discovery', number: 1, name: 'Research Discovery', path: '/discovery', summary: 'Find the right literature.' },
  { id: 'library', number: 2, name: 'Research Library', path: '/library', summary: 'The organized collection of sources.' },
  { id: 'reader', number: 3, name: 'Intelligent Reader', path: '/reader', summary: 'Read and understand a paper deeply.' },
  { id: 'intelligence', number: 4, name: 'Research Intelligence', path: '/intelligence', summary: 'Understand a body of literature, not just one paper.' },
  { id: 'graph', number: 5, name: 'Research Graph', path: '/graph', summary: 'See how research connects.' },
  { id: 'gaps', number: 6, name: 'Research Gap Intelligence', path: '/gaps', summary: "Find what hasn't been done yet." },
  { id: 'visual-lab', number: 7, name: 'Visual Lab', path: '/visual-lab', summary: 'Think and communicate visually.' },
  { id: 'experiment-lab', number: 8, name: 'Experiment Lab', path: '/experiment-lab', summary: 'Turn ideas into evidence.' },
  { id: 'agents', number: 9, name: 'AI Research Agents', path: '/agents', summary: 'Delegate multi-step research work.' },
  { id: 'workspace', number: 10, name: 'Research Workspace', path: '/workspace', summary: 'The home where everything comes together.' },
]

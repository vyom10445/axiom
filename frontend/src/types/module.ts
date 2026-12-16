import type { LucideIcon } from 'lucide-react'

/** One of Axiom's ten product modules, as listed in docs/PRODUCT_OVERVIEW.md. */
export type ModuleDefinition = {
  /** Stable identifier, also used for the URL segment. */
  id: string
  name: string
  /** Route path, e.g. "/discovery". */
  path: `/${string}`
  /** One-line purpose shown in navigation and on placeholder pages. */
  summary: string
  /** Lucide icon shown in navigation. */
  icon: LucideIcon
  /**
   * Which layout archetype the module will use (docs/DESIGN_SYSTEM.md):
   * document (reading/list pages), reader (paper + side panel),
   * canvas (full-bleed interactive surface), console (dense panes, logs, tables).
   */
  layout: 'document' | 'reader' | 'canvas' | 'console'
}

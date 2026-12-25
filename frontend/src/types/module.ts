import type { LucideIcon } from 'lucide-react'

/**
 * The part of the research process a module serves. Each stage has its own
 * hue (docs/DESIGN_SYSTEM.md), so color tells you where you are in the work.
 */
export type StageId = 'collect' | 'understand' | 'create' | 'orchestrate'

export type StageDefinition = {
  id: StageId
  name: string
  /** One line: what this stage of the work is for. */
  summary: string
}

/** One of Axiom's ten product modules, as listed in docs/PRODUCT_OVERVIEW.md. */
export type ModuleDefinition = {
  /** Stable identifier, also used for the URL segment. */
  id: string
  name: string
  /** Compact name for tight spaces (the research map, small screens). */
  shortName: string
  /** Route path, e.g. "/discovery". */
  path: `/${string}`
  /** One-line purpose shown in navigation and on the research map. */
  summary: string
  /** Lucide icon shown in navigation. */
  icon: LucideIcon
  stage: StageId
  /**
   * Which layout archetype the module uses (docs/DESIGN_SYSTEM.md):
   * document (reading/list pages), reader (paper + side panel),
   * canvas (full-bleed interactive surface), console (dense panes, logs, tables).
   */
  layout: 'document' | 'reader' | 'canvas' | 'console'
}

/**
 * A directed connection between two modules: work or data flows from → to.
 * `planned`: part of the product vision, but nothing carries it yet. The UI must say so.
 */
export type ModuleFlow = { from: string; to: string; planned?: true }

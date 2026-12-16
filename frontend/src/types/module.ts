/** One of Axiom's ten product modules, as listed in docs/PRODUCT_OVERVIEW.md. */
export type ModuleDefinition = {
  /** Stable identifier, also used for the URL segment. */
  id: string
  /** Position in the product overview (1–10). */
  number: number
  name: string
  /** Route path, e.g. "/discovery". */
  path: `/${string}`
  /** One-line purpose shown in navigation and on placeholder pages. */
  summary: string
}

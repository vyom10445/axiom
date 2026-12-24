/**
 * Layout archetype "console" (docs/DESIGN_SYSTEM.md §8): dense panes for records, built
 * with the Experiment Lab (Session 4.7).
 *
 *   ┌ header: what's open and its actions ─────────────┐
 *   │ ledger (the list)  │ main pane (the selected one) │
 *   └────────────────────┴──────────────────────────────┘
 *
 * ≥ 1024px it fills the sheet's height (`flex: 1 1 0px`, as ReaderLayout explains), and
 * the ledger and the main pane scroll on their own, so the list stays beside what's
 * selected. Below, the ledger comes first and the page scrolls as one column.
 */
export function ConsoleLayout({ header, ledger, ledgerLabel, main }: { header: React.ReactNode; ledger: React.ReactNode; ledgerLabel: string; main: React.ReactNode }) {
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-[1_1_0px]">
      {header}
      <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
        <nav aria-label={ledgerLabel} className="border-b border-border bg-sheet lg:w-[19rem] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
          {ledger}
        </nav>
        <div className="min-w-0 bg-field lg:flex-1 lg:overflow-y-auto">{main}</div>
      </div>
    </div>
  )
}

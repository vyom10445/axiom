/**
 * A chart's numbers as a table, behind a disclosure: the accessible view of every chart
 * (screen readers, exact values, and anyone who can't tell its colors apart).
 */
export function NumbersTable({ caption, columns, rows, summary = 'Show the numbers' }: { caption: string; columns: string[]; rows: (string | number)[][]; summary?: string }) {
  return (
    <details className="group">
      <summary className="cursor-pointer rounded-xs type-meta text-primary hover:underline">{summary}</summary>
      <div role="region" aria-label={caption} tabIndex={0} className="mt-2 max-h-72 overflow-auto rounded-sm border border-border">
        <table className="w-full border-collapse type-meta">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-card">
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className="border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                {row.map((cell, j) => (
                  <td key={j} className="px-2 py-1 text-foreground tabular-nums">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

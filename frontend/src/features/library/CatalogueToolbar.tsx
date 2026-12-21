import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Tooltip } from '@/components/ui/tooltip'
import { LIMITS, SORT_OPTIONS, STATUS_OPTIONS, type WorkspaceOption } from './api'

/** The catalogue's view, as it appears in the URL (raw strings: the server validates them). */
export type CatalogueView = { q: string; status: string; sort: string; workspace: string }

type CatalogueToolbarProps = {
  view: CatalogueView
  onChange: (changes: Partial<CatalogueView>) => void
  workspaces: readonly WorkspaceOption[] | null
}

/** Wait this long after the last keystroke before searching, so typing a word sends one request, not one per letter. */
const SEARCH_DELAY_MS = 300

/**
 * Search, filter and sort for the catalogue. Every choice lives in the URL
 * (`?q=&status=&sort=&workspace=`), so a view survives a reload, Back and Forward
 * move between views, and a view can be linked to.
 *
 * The search box keeps its own text while typing and writes it to the URL after
 * a pause (debouncing). When the URL changes from elsewhere (Back, "Clear
 * filters"), the box takes the new value.
 */
export function CatalogueToolbar({ view, onChange, workspaces }: CatalogueToolbarProps) {
  const [text, setText] = useState(view.q)
  // Adopt a q that changed outside this box. Done during render (React's pattern
  // for "state derived from a prop that can also be edited"), not in an effect.
  const [seenQ, setSeenQ] = useState(view.q)
  if (view.q !== seenQ) {
    setSeenQ(view.q)
    setText(view.q)
  }

  useEffect(() => {
    if (text.trim() === view.q) return
    const timer = window.setTimeout(() => onChange({ q: text.trim() }), SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [text, view.q, onChange])

  return (
    <div role="search" className="mb-3 grid gap-2">
      <div className="relative min-w-0">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle-foreground" />
        <input
          type="search"
          aria-label="Search papers"
          value={text}
          maxLength={LIMITS.search}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onChange({ q: text.trim() }) // search now, without waiting
            if (e.key === 'Escape' && text) setText('')
          }}
          placeholder="Search titles, authors, abstracts, DOIs"
          className={
            'h-8 w-full min-w-0 rounded-sm border border-input bg-card pr-8 pl-8 text-sm text-foreground ' +
            'shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--ink)_6%,transparent)] transition-colors placeholder:text-subtle-foreground ' +
            'hover:border-muted-foreground focus-visible:border-ring focus-visible:outline-offset-0 [&::-webkit-search-cancel-button]:hidden'
          }
        />
        {text && (
          <Tooltip label="Clear search">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear search"
              onClick={() => {
                setText('')
                onChange({ q: '' })
              }}
              className="absolute top-1/2 right-0.5 size-7 -translate-y-1/2"
            >
              <X />
            </Button>
          </Tooltip>
        )}
      </div>

      {/* The three choices share one row, evenly; on a phone they wrap. */}
      <div className="flex flex-wrap gap-2 [&>*]:min-w-36 [&>*]:flex-1">
        <NativeSelect aria-label="Processing status" value={view.status} onChange={(e) => onChange({ status: e.target.value })}>
          <option value="">Any status</option>
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>

        {workspaces && workspaces.length > 0 && (
          <NativeSelect aria-label="Workspace" value={view.workspace} onChange={(e) => onChange({ workspace: e.target.value })}>
            <option value="">All workspaces</option>
            {view.workspace && !workspaces.some((w) => w.id === view.workspace) && <option value={view.workspace}>Unknown workspace</option>}
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </NativeSelect>
        )}

        <NativeSelect aria-label="Sort by" value={view.sort || 'newest'} onChange={(e) => onChange({ sort: e.target.value === 'newest' ? '' : e.target.value })}>
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  )
}

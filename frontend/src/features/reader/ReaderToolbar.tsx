import { ChevronLeft, ChevronRight, ExternalLink, MessageSquareQuote, Minus, PanelRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { PanelView } from './ReaderPanel'
import { MAX_PERCENT, MIN_PERCENT, stepZoom, ZOOM_STEPS, type Zoom } from './zoom'

/** The document's state, as far as the toolbar needs it. Null while it loads or if it failed. */
export type ReaderNavigation = {
  pageCount: number
  currentPage: number
  goToPage: (number: number) => void
  zoom: Zoom
  /** The effective percentage (fit modes resolve to one). */
  percent: number
  setZoom: (zoom: Zoom) => void
}

type ReaderToolbarProps = {
  title: string
  /** Where "back" goes: the paper's record in the Library. */
  recordHref: string
  fileUrl: string | null
  navigation: ReaderNavigation | null
  /** Which panel view is open, or null when the panel is hidden. */
  panel: PanelView | null
  /** Open that view, or hide the panel if it's the one showing. */
  onTogglePanel: (view: PanelView) => void
}

/**
 * The reader's bar: back to the record, the title, page navigation, zoom, and
 * the panel toggles (Ask, Details). Its bottom edge is a track in the Understand hue that fills
 * as you move through the paper: the reading position at a glance.
 */
export function ReaderToolbar({ title, recordHref, fileUrl, navigation, panel, onTogglePanel }: ReaderToolbarProps) {
  const progress = navigation && navigation.pageCount > 1 ? (navigation.currentPage - 1) / (navigation.pageCount - 1) : navigation ? 1 : 0

  return (
    <div className="relative flex h-12 shrink-0 items-center gap-2 border-b border-border px-2 md:px-3">
      <Tooltip label="Back to the paper's record">
        <Button asChild variant="ghost" size="icon" aria-label="Back to the paper's record">
          <Link to={recordHref}>
            <ChevronLeft />
          </Link>
        </Button>
      </Tooltip>
      <h1 className="m-0 min-w-0 flex-1 truncate type-subheading text-foreground" title={title}>
        {title}
      </h1>

      {navigation && <PageControls navigation={navigation} />}
      {navigation && <ZoomControls navigation={navigation} />}

      <div className="flex items-center gap-0.5 border-l border-border pl-2">
        {fileUrl && (
          <Tooltip label="Open in the browser's viewer">
            <Button asChild variant="ghost" size="icon" aria-label="Open the PDF in a new tab">
              <a href={fileUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink />
              </a>
            </Button>
          </Tooltip>
        )}
        <Tooltip label={panel === 'ask' ? 'Hide questions' : 'Ask this paper'}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Ask this paper"
            aria-pressed={panel === 'ask'}
            onClick={() => onTogglePanel('ask')}
            className={cn(panel === 'ask' && 'bg-accent text-foreground')}
          >
            <MessageSquareQuote />
          </Button>
        </Tooltip>
        <Tooltip label={panel === 'details' ? 'Hide details' : 'Show details'}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Paper details"
            aria-pressed={panel === 'details'}
            onClick={() => onTogglePanel('details')}
            className={cn(panel === 'details' && 'bg-accent text-foreground')}
          >
            <PanelRight />
          </Button>
        </Tooltip>
      </div>

      {/* Reading position. Decorative: the page number says the same in words. */}
      <div aria-hidden="true" className="absolute inset-x-0 -bottom-px h-0.5">
        <div
          className={cn('h-full origin-left transition-transform duration-300', STAGE_STYLES.understand.bg)}
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>
    </div>
  )
}

function PageControls({ navigation }: { navigation: ReaderNavigation }) {
  const { currentPage, pageCount, goToPage } = navigation
  // What's typed in the page field; null while it isn't being edited (then it shows the current page).
  const [draft, setDraft] = useState<string | null>(null)

  function commit() {
    if (draft === null) return
    const number = Number.parseInt(draft, 10)
    if (Number.isFinite(number)) goToPage(Math.min(pageCount, Math.max(1, number)))
    setDraft(null)
  }

  return (
    <div className="flex items-center gap-1">
      <Tooltip label="Previous page">
        <Button variant="ghost" size="icon" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => goToPage(currentPage - 1)}>
          <ChevronLeft />
        </Button>
      </Tooltip>
      <label className="flex items-center gap-1.5 type-body text-muted-foreground">
        <span className="sr-only">Page number</span>
        <Input
          inputMode="numeric"
          aria-describedby="reader-page-count"
          value={draft ?? String(currentPage)}
          onFocus={(event) => {
            setDraft(String(currentPage))
            event.currentTarget.select()
          }}
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
            if (event.key === 'Escape') setDraft(null)
          }}
          className="h-7 w-11 px-1 text-center tabular"
        />
        <span id="reader-page-count" className="tabular whitespace-nowrap">
          of {pageCount}
        </span>
      </label>
      <Tooltip label="Next page">
        <Button variant="ghost" size="icon" aria-label="Next page" disabled={currentPage >= pageCount} onClick={() => goToPage(currentPage + 1)}>
          <ChevronRight />
        </Button>
      </Tooltip>
    </div>
  )
}

function ZoomControls({ navigation }: { navigation: ReaderNavigation }) {
  const { zoom, percent, setZoom } = navigation
  const rounded = Math.round(percent)
  const value = zoom.mode === 'custom' ? String(zoom.percent) : zoom.mode
  const isStep = (ZOOM_STEPS as readonly number[]).includes(rounded)

  return (
    <div className="hidden items-center gap-1 border-l border-border pl-2 sm:flex">
      <Tooltip label="Zoom out" shortcut="Ctrl −">
        <Button variant="ghost" size="icon" aria-label="Zoom out" disabled={percent <= MIN_PERCENT} onClick={() => setZoom(stepZoom(percent, -1))}>
          <Minus />
        </Button>
      </Tooltip>
      <NativeSelect
        aria-label="Zoom"
        value={value}
        onChange={(event) => {
          const v = event.target.value
          setZoom(v === 'fit-width' || v === 'fit-page' ? { mode: v } : { mode: 'custom', percent: Number(v) })
        }}
        className="w-[9.5rem] [&_select]:h-7 [&_select]:tabular"
      >
        {/* The fit options show the percentage they work out to. */}
        <option value="fit-width">Fit width{zoom.mode === 'fit-width' ? ` (${rounded}%)` : ''}</option>
        <option value="fit-page">Fit page{zoom.mode === 'fit-page' ? ` (${rounded}%)` : ''}</option>
        {zoom.mode === 'custom' && !isStep && <option value={String(zoom.percent)}>{rounded}%</option>}
        {ZOOM_STEPS.map((step) => (
          <option key={step} value={String(step)}>
            {step}%
          </option>
        ))}
      </NativeSelect>
      <Tooltip label="Zoom in" shortcut="Ctrl +">
        <Button variant="ghost" size="icon" aria-label="Zoom in" disabled={percent >= MAX_PERCENT} onClick={() => setZoom(stepZoom(percent, 1))}>
          <Plus />
        </Button>
      </Tooltip>
    </div>
  )
}

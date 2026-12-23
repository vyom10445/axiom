import { FileQuestion, FileSearch, FileWarning, LockKeyhole, Unplug } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { getModule, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ReaderLayout } from '@/layouts/ReaderLayout'
import { fileSize } from '@/lib/format'
import { getPaper, paperFileUrl, type ReaderPaper } from './api'
import type { PdfProblem } from './pdf'
import { PdfViewport, type PdfViewportHandle } from './PdfViewport'
import type { AnswerSource } from './api'
import { AskPanel } from './AskPanel'
import { PaperDetails, ReaderPanel, type PanelView } from './ReaderPanel'
import { ReaderToolbar, type ReaderNavigation } from './ReaderToolbar'
import { usePdfDocument } from './usePdfDocument'
import { useQuestions } from './useQuestions'
import { DEFAULT_ZOOM, scaleFor, stepZoom, zoomPercent, type Zoom } from './zoom'

const module = getModule('reader')
const tone = STAGE_STYLES[module.stage].text

/** /reader/:paperId(?page=N): one paper's PDF, read in place. */
export function ReaderPage() {
  const { paperId = '' } = useParams()
  const fetcher = useCallback((signal: AbortSignal) => getPaper(paperId, signal), [paperId])
  const query = useApiQuery(fetcher)
  useDocumentTitle(query.status === 'success' ? query.data.title : module.name)

  if (query.status === 'loading') return <ReaderSkeleton />
  if (query.status === 'error') {
    return (
      <DocumentLayout>
        {/* A malformed id (422) means the same to the reader as a missing one (404). */}
        {query.error.status === 404 || query.error.status === 422 ? (
          <EmptyState
            icon={FileSearch}
            tone={tone}
            title="Paper not found"
            description="It may have been removed, or the link is incomplete. Choose a paper to read from the Library."
            actions={
              <Button asChild variant="secondary" size="sm">
                <Link to="/reader">Choose a paper</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load this paper" error={query.error} onRetry={query.reload} />
        )}
      </DocumentLayout>
    )
  }
  const paper = query.data
  if (!paper.file) {
    return (
      <DocumentLayout>
        <EmptyState
          icon={FileQuestion}
          tone={tone}
          title="This paper has no PDF"
          description="There's nothing to read yet. Papers get a PDF when you upload one in the Library."
          actions={
            <Button asChild variant="secondary" size="sm">
              <Link to={`/library/${paper.id}`}>Go to its record</Link>
            </Button>
          }
        />
      </DocumentLayout>
    )
  }
  // Keyed by paper: opening another paper starts from a fresh reader state.
  return <Reader key={paper.id} paper={paper} />
}

function initialPanel(): PanelView | null {
  // Open by default where it fits beside a full-width page; closed on smaller screens.
  return window.matchMedia('(min-width: 80rem)').matches ? 'details' : null
}

/** Below 1024px the panel covers the desk (ReaderLayout), so it gets out of the way of a cited page. */
function panelCoversDesk(): boolean {
  return !window.matchMedia('(min-width: 64rem)').matches
}

function Reader({ paper }: { paper: ReaderPaper }) {
  const fileUrl = paperFileUrl(paper.id)
  const doc = usePdfDocument(fileUrl)
  const recordHref = `/library/${paper.id}`
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [initialPage] = useState(() => Math.max(1, Number.parseInt(searchParams.get('page') ?? '', 10) || 1))
  const [currentPage, setCurrentPage] = useState(initialPage)
  const [zoom, setZoom] = useState<Zoom>(DEFAULT_ZOOM)
  const [panel, setPanel] = useState<PanelView | null>(initialPanel)
  const questions = useQuestions(paper.id)
  const viewport = useRef<PdfViewportHandle>(null)

  // The desk's size, for the fit-to-width and fit-to-page zooms.
  const desk = useRef<HTMLDivElement>(null)
  const [deskSize, setDeskSize] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const el = desk.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setDeskSize((s) => (s && s.width === width && s.height === height ? s : { width, height }))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // The current page lives in the URL (?page=N), replaced rather than pushed: a
  // link opens at that page, a reload keeps your place, and scrolling doesn't
  // fill the Back history. Built from window.location.search, not the router's
  // copy, which can lag a render behind (see CLAUDE.md).
  const handlePageChange = useCallback(
    (number: number) => {
      setCurrentPage(number)
      const params = new URLSearchParams(window.location.search)
      if (number === 1) params.delete('page')
      else params.set('page', String(number))
      const search = params.size > 0 ? `?${params}` : ''
      if (search !== window.location.search) navigate({ search }, { replace: true, preventScrollReset: true })
    },
    [navigate],
  )

  const ready = doc.status === 'ready' ? doc : null
  // Fit modes are measured against the first page (most papers are uniform).
  const percent = ready && deskSize ? zoomPercent(zoom, deskSize, ready.pages[0]) : 100

  // Ctrl/⌘ +, − and 0 zoom the paper rather than the whole app, as in other PDF readers.
  useEffect(() => {
    if (!ready) return
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (event.key === '+' || event.key === '=') setZoom(stepZoom(percent, 1))
      else if (event.key === '-') setZoom(stepZoom(percent, -1))
      else if (event.key === '0') setZoom(DEFAULT_ZOOM)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [ready, percent])

  // A citation opens the page its passage starts on. (Highlighting the passage on the
  // page is deferred: the offsets are into PyMuPDF's text, not pdf.js's text layer.)
  const openSource = useCallback(
    (source: AnswerSource) => {
      if (!ready) return
      viewport.current?.goToPage(source.start_page)
      if (panelCoversDesk()) setPanel(null)
    },
    [ready],
  )

  const navigation: ReaderNavigation | null = ready
    ? {
        pageCount: ready.pages.length,
        currentPage,
        goToPage: (number) => viewport.current?.goToPage(number),
        zoom,
        percent,
        setZoom,
      }
    : null

  return (
    <ReaderLayout
      toolbar={
        <ReaderToolbar
          title={paper.title}
          recordHref={recordHref}
          fileUrl={fileUrl}
          navigation={navigation}
          panel={panel}
          onTogglePanel={(view) => setPanel((current) => (current === view ? null : view))}
        />
      }
      panelOpen={panel !== null}
      panelLabel={panel === 'ask' ? 'Questions about this paper' : 'Paper details'}
      panel={
        <ReaderPanel
          view={panel ?? 'details'}
          onViewChange={setPanel}
          onClose={() => setPanel(null)}
          details={<PaperDetails paper={paper} pageCount={ready ? ready.pages.length : paper.file?.page_count ?? null} recordHref={recordHref} />}
          ask={<AskPanel entries={questions.entries} pending={questions.pending} onAsk={questions.ask} onRetry={questions.retry} onOpenSource={openSource} />}
        />
      }
    >
      <div ref={desk} className="flex min-h-0 flex-1 flex-col">
        {ready && deskSize && (
          <PdfViewport ref={viewport} pages={ready.pages} scale={scaleFor(percent)} initialPage={initialPage} onPageChange={handlePageChange} />
        )}
        {doc.status === 'loading' && <LoadingDesk loaded={doc.loaded} total={doc.total ?? paper.file?.size_bytes ?? null} />}
        {doc.status === 'error' && <ProblemDesk problem={doc.problem} fileUrl={fileUrl} recordHref={recordHref} onRetry={doc.retry} />}
      </div>
    </ReaderLayout>
  )
}

/** The desk with a blank page while the PDF downloads and pdf.js reads its structure. */
function LoadingDesk({ loaded, total }: { loaded: number; total: number | null }) {
  const ratio = total ? Math.min(1, loaded / total) : null
  return (
    <div className="grid flex-1 place-items-center bg-muted p-6">
      <div className="grid aspect-[1/1.294] w-[min(22rem,100%)] place-content-center gap-3 rounded-xs bg-paper p-8 shadow-raised">
        <p className="m-0 text-center type-subheading text-paper-foreground">Opening the PDF</p>
        <div
          role="progressbar"
          aria-label="Opening the PDF"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={ratio === null ? undefined : Math.round(ratio * 100)}
          className="h-1 w-44 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--paper-ink)_18%,transparent)]"
        >
          {ratio === null ? (
            <div className="h-full w-2/5 bg-stage-understand motion-safe:animate-[progress-sweep_1s_var(--ease-out)_infinite]" />
          ) : (
            <div className="h-full origin-left bg-stage-understand transition-transform" style={{ transform: `scaleX(${ratio})` }} />
          )}
        </div>
        <p className="m-0 text-center type-meta text-paper-foreground">
          {total && loaded > 0 ? `${fileSize(loaded)} of ${fileSize(total)}` : ' '}
        </p>
      </div>
    </div>
  )
}

/** Why the PDF can't be shown, and what to do instead. */
function ProblemDesk({ problem, fileUrl, recordHref, onRetry }: { problem: PdfProblem; fileUrl: string; recordHref: string; onRetry: () => void }) {
  const openInBrowser = (
    <Button asChild variant="primary" size="sm">
      <a href={fileUrl} target="_blank" rel="noopener noreferrer">
        Open in the browser's viewer
      </a>
    </Button>
  )
  const retry = (
    <Button variant="secondary" size="sm" onClick={onRetry}>
      Try again
    </Button>
  )
  const back = (
    <Button asChild variant="secondary" size="sm">
      <Link to={recordHref}>Go to its record</Link>
    </Button>
  )

  const content = {
    password: {
      icon: LockKeyhole,
      title: 'This PDF is password protected',
      description: "The Reader can't open password-protected PDFs yet. Your browser's viewer can ask for the password.",
      actions: openInBrowser,
    },
    invalid: {
      icon: FileWarning,
      title: "This file can't be read as a PDF",
      description: "It may be damaged or use a feature the Reader doesn't support. The browser's viewer might still open it.",
      actions: (
        <>
          {openInBrowser}
          {back}
        </>
      ),
    },
    missing: {
      icon: FileQuestion,
      title: 'The stored PDF is missing',
      description: "The paper's record exists, but its file couldn't be read from storage.",
      actions: (
        <>
          {retry}
          {back}
        </>
      ),
    },
    unreachable: {
      icon: Unplug,
      title: "Couldn't reach the Axiom API",
      description: 'Check that the backend is running on port 8000, then try again.',
      actions: retry,
    },
    other: {
      icon: FileWarning,
      title: "Couldn't open this PDF",
      description: problem.message,
      actions: (
        <>
          {retry}
          {openInBrowser}
        </>
      ),
    },
  }[problem.kind]

  return (
    <div role="alert" className="grid flex-1 place-items-center bg-muted p-6">
      <EmptyState className="w-full max-w-reading bg-sheet" tone={tone} {...content} />
    </div>
  )
}

function ReaderSkeleton() {
  return (
    <ReaderLayout
      toolbar={
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
          <span className="skeleton h-4 w-64 max-w-1/2" />
        </div>
      }
    >
      <div className="grid flex-1 place-items-center bg-muted p-6">
        <span aria-hidden="true" className="aspect-[1/1.294] w-[min(22rem,100%)] rounded-xs bg-paper shadow-raised" />
        <span className="sr-only" role="status">
          Loading paper
        </span>
      </div>
    </ReaderLayout>
  )
}

import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { getPaperText, type PaperText } from './api'

const count = new Intl.NumberFormat()

type TextState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; text: PaperText }
  | { status: 'error'; error: ApiError }

/**
 * The extracted text, page by page, loaded only when asked for: a long paper's
 * text is hundreds of kilobytes, and most visits to this page don't need it.
 * Once loaded it stays in memory while the page is open, so hiding and showing
 * again costs nothing.
 *
 * This is the raw extraction, shown so it can be checked: reading a paper
 * properly (layout, figures, highlights) is the Intelligent Reader's job.
 */
export function PaperTextView({ paperId }: { paperId: string }) {
  const [state, setState] = useState<TextState>({ status: 'idle' })
  const [open, setOpen] = useState(false)

  async function load() {
    setState({ status: 'loading' })
    try {
      setState({ status: 'success', text: await getPaperText(paperId, new AbortController().signal) })
    } catch (error) {
      setState({ status: 'error', error: error instanceof ApiError ? error : new ApiError(String(error), 0) })
    }
  }

  function toggle() {
    if (!open && state.status !== 'success') void load()
    setOpen((o) => !o)
  }

  return (
    <section aria-labelledby="text-title" className="mb-10 border-t border-border pt-8">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="text-title" className="m-0 type-heading text-foreground">
          Extracted text
        </h2>
        <Button variant="secondary" size="sm" onClick={toggle} aria-expanded={open} aria-controls="paper-text" loading={state.status === 'loading'}>
          {open ? <ChevronUp /> : <ChevronDown />} {open ? 'Hide text' : 'Show text'}
        </Button>
      </div>
      <p className="m-0 max-w-reading type-body text-muted-foreground">
        {state.status === 'success'
          ? `${count.format(state.text.char_count)} characters across ${state.text.page_count === 1 ? '1 page' : `${state.text.page_count} pages`}.`
          : 'The plain text read from the PDF, as later modules will see it.'}
      </p>

      <div id="paper-text" hidden={!open} className="mt-5">
        {state.status === 'loading' && (
          <div aria-hidden="true" className="grid max-w-reading gap-2.5">
            {[100, 94, 97, 62].map((w, i) => (
              <span key={i} className="skeleton h-3.5" style={{ width: `${w}%` }} />
            ))}
          </div>
        )}
        {state.status === 'error' && <ErrorNotice title="Couldn't load the text" error={state.error} onRetry={load} size="sm" />}
        {state.status === 'success' && (
          <ol className="m-0 grid max-w-reading list-none gap-8 p-0">
            {state.text.pages.map((page) => (
              <li key={page.page_number} aria-label={`Page ${page.page_number}`}>
                <p className="m-0 mb-2 flex items-center gap-3 type-meta text-subtle-foreground">
                  Page {page.page_number}
                  <span aria-hidden="true" className="h-px flex-1 bg-border" />
                </p>
                {page.text.trim() ? (
                  <p className="m-0 type-body whitespace-pre-wrap break-words text-foreground">{page.text}</p>
                ) : (
                  <p className="m-0 type-body text-subtle-foreground">No text on this page (it may be an image).</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

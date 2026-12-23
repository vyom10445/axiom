import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { useCallback, useEffect, useState } from 'react'
import { describePdfProblem, loadPdf, type PdfProblem } from './pdf'

/** A page and its size at 100% (in PDF points, 1/72 inch), with its own rotation applied. */
export type PdfPageInfo = { page: PDFPageProxy; width: number; height: number }

export type PdfDocumentState =
  | { status: 'loading'; loaded: number; total: number | null }
  | { status: 'ready'; doc: PDFDocumentProxy; pages: PdfPageInfo[] }
  | { status: 'error'; problem: PdfProblem }

type Settled = { key: string; state: Exclude<PdfDocumentState, { status: 'loading' }> }

/**
 * Load the PDF at `url` with pdf.js, then read every page's size, so the Reader
 * can lay out the whole document (and jump to any page) before drawing any of
 * it. Getting a page is cheap: pdf.js reads the page's dictionary, not its
 * content, and caches the proxy for drawing later.
 *
 * Same pattern as useApiQuery: "loading" is derived from whether the last
 * settled result belongs to the current url and attempt. `retry` loads again.
 */
export function usePdfDocument(url: string): PdfDocumentState & { retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<Settled | null>(null)
  const [progress, setProgress] = useState<{ key: string; loaded: number; total: number | null } | null>(null)
  const key = `${attempt}:${url}`

  useEffect(() => {
    const task = loadPdf(url)
    let cancelled = false

    task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
      if (!cancelled) setProgress({ key, loaded, total: total > 0 ? total : null })
    }

    task.promise
      .then(async (doc) => {
        const pages = await Promise.all(
          Array.from({ length: doc.numPages }, async (_, i) => {
            const page = await doc.getPage(i + 1)
            const { width, height } = page.getViewport({ scale: 1 })
            return { page, width, height }
          }),
        )
        if (!cancelled) setSettled({ key, state: { status: 'ready', doc, pages } })
      })
      .catch((error: unknown) => {
        if (!cancelled) setSettled({ key, state: { status: 'error', problem: describePdfProblem(error) } })
      })

    // Leaving the page (or retrying) cancels the download and frees the
    // document's memory and its worker-side data.
    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [url, key])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  if (settled?.key === key) return { ...settled.state, retry }
  const current = progress?.key === key ? progress : null
  return { status: 'loading', loaded: current?.loaded ?? 0, total: current?.total ?? null, retry }
}

// pdf.js setup: the one module that configures Mozilla's PDF renderer.
//
// How pdf.js is split:
//   main thread  getDocument() → PDFDocumentProxy → PDFPageProxy.render(canvas)
//   web worker   parses the PDF (fonts, images, content streams) off the main
//                thread, so a heavy paper doesn't freeze the page while loading.
// The two talk through postMessage. Pages are painted on the main thread, into
// canvases the Reader creates (pdf.js 6 can also paint in a worker, but only
// when a renderer script is configured; we don't, see TECH_STACK.md).

import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask } from 'pdfjs-dist'
// `?url`: Vite copies the worker into the build and gives us its URL.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

/**
 * Data files pdf.js loads only when a PDF needs them: character maps for CJK
 * text (cmaps), the 14 standard fonts when a PDF doesn't embed them
 * (standard_fonts), and decoders for JPEG 2000 / JBIG2 scans (wasm).
 *
 * pdf.js normally fetches them from a base URL + file name, which needs the
 * folders copied into the build unhashed. Instead, Vite's import.meta.glob turns
 * each file into a build asset (eager + ?url: just URL strings, nothing is
 * downloaded until pdf.js asks), and BundledDataFactory below maps the names
 * pdf.js asks for to those URLs. Giving pdf.js a factory also makes it fetch
 * these files through the main thread rather than inside the worker.
 */
const DATA_FILES = import.meta.glob<string>(
  [
    '/node_modules/pdfjs-dist/cmaps/*.bcmap',
    '/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
    '/node_modules/pdfjs-dist/wasm/*.wasm',
  ],
  { query: '?url', import: 'default', eager: true },
)

const DATA_FOLDER: Record<string, string> = {
  cMapUrl: 'cmaps',
  standardFontDataUrl: 'standard_fonts',
  wasmUrl: 'wasm',
}

/** Implements pdf.js's BinaryDataFactory interface (`fetch({ kind, filename })`). */
class BundledDataFactory {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = DATA_FILES[`/node_modules/pdfjs-dist/${DATA_FOLDER[kind]}/${filename}`]
    if (!url) throw new Error(`pdf.js asked for a data file that isn't bundled: ${kind} ${filename}`)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Couldn't load ${url}: HTTP ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

/**
 * Start loading a PDF from a URL. pdf.js requests the file itself: first a
 * normal GET; if the server answers `Accept-Ranges: bytes` (ours does, and CORS
 * exposes the header), it fetches the parts it needs with Range requests and
 * streams the rest. Call `destroy()` on the task to cancel and free memory.
 */
export function loadPdf(url: string): PDFDocumentLoadingTask {
  return getDocument({
    url,
    withCredentials: true, // the session cookie: the API checks who owns the paper
    BinaryDataFactory: BundledDataFactory,
    // Our PDFs are uploads: never run scripts or XFA forms from them.
    enableXfa: false,
  })
}

export type PdfProblem = {
  kind: 'password' | 'invalid' | 'missing' | 'unreachable' | 'other'
  message: string
}

/**
 * Turn a pdf.js load failure into something the interface can explain.
 * pdf.js recreates worker errors on the main thread, so check `name` rather
 * than `instanceof`.
 */
export function describePdfProblem(error: unknown): PdfProblem {
  const name = error instanceof Error ? error.name : ''
  const message = error instanceof Error ? error.message : String(error)
  const status = (error as { status?: unknown } | null)?.status

  if (name === 'PasswordException') return { kind: 'password', message }
  if (name === 'InvalidPDFException') return { kind: 'invalid', message }
  if (name === 'ResponseException') {
    // 404: the paper is gone (or belongs to someone else). 503: the record exists
    // but the stored file is missing or unreadable (routes/papers.py).
    if (status === 404 || status === 503) return { kind: 'missing', message }
    // Status 0: no response at all (backend down, CORS blocked, offline).
    if (status === 0) return { kind: 'unreachable', message }
  }
  if (/fetch|network/i.test(message)) return { kind: 'unreachable', message }
  return { kind: 'other', message }
}

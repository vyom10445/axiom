import { TextLayer, type PDFPageProxy } from 'pdfjs-dist'
import { memo, useEffect, useRef, useState } from 'react'

/**
 * The most pixels one page canvas may hold (4096 × 4096). A canvas costs 4 bytes
 * per pixel: a page at 400% on a high-density screen would otherwise need
 * hundreds of MB, and browsers refuse very large canvases outright.
 */
const MAX_CANVAS_PIXELS = 4096 * 4096

type PdfPageProps = {
  page: PDFPageProxy
  /** 1-based, for labels. */
  number: number
  /** CSS pixels per PDF point. */
  scale: number
  /** The page's box size at this scale, in CSS pixels (laid out by PdfViewport). */
  width: number
  height: number
  /** Draw it? Only pages on or near the screen are drawn; the rest are empty boxes. */
  drawn: boolean
}

/**
 * One PDF page: a white box of exactly the page's size, holding
 *   1. a canvas pdf.js paints the page into, and
 *   2. a text layer: transparent text positioned over the painted glyphs, so
 *      text can be selected, copied, found and read by screen readers.
 *
 * React owns the box and its size; pdf.js owns what's inside. The effect
 * creates both layers off-screen and swaps them in when they're ready, so the
 * old (stretched) drawing stays visible while a new zoom level renders instead
 * of flashing white. Leaving the screen removes them to free memory.
 */
export const PdfPage = memo(function PdfPage({ page, number, scale, width, height, drawn }: PdfPageProps) {
  const canvasHost = useRef<HTMLDivElement>(null)
  const textHost = useRef<HTMLDivElement>(null)
  // The scale at which drawing failed (derived per scale, so a new zoom tries again).
  const [failedAt, setFailedAt] = useState<number | null>(null)

  useEffect(() => {
    const canvasBox = canvasHost.current
    const textBox = textHost.current
    if (!canvasBox || !textBox) return

    if (!drawn) {
      canvasBox.replaceChildren()
      textBox.replaceChildren()
      page.cleanup() // release the page's decoded fonts and images; it can be drawn again later
      return
    }

    let cancelled = false
    const viewport = page.getViewport({ scale })

    // Draw at the screen's pixel density (sharp on high-DPI screens), within the cap.
    const density = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width * density)
    canvas.height = Math.floor(viewport.height * density)
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    canvas.setAttribute('aria-hidden', 'true') // the text layer carries the content for assistive tech

    const renderTask = page.render({
      canvas,
      viewport,
      transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0],
    })
    renderTask.promise.then(
      () => {
        if (!cancelled) canvasBox.replaceChildren(canvas)
      },
      (error: unknown) => {
        // Cancelling (scrolled away, zoomed again) is not a failure.
        if (!cancelled && (error as Error)?.name !== 'RenderingCancelledException') setFailedAt(scale)
      },
    )

    const textContainer = document.createElement('div')
    textContainer.className = 'textLayer'
    const textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: textContainer, viewport })
    textLayer.render().then(
      () => {
        if (!cancelled) textBox.replaceChildren(textContainer)
      },
      () => {
        // Without text the page still reads; selection just isn't available.
      },
    )

    return () => {
      cancelled = true
      renderTask.cancel()
      textLayer.cancel()
    }
  }, [page, scale, drawn])

  const failed = failedAt === scale

  return (
    <div
      data-page-number={number}
      role="region"
      aria-label={`Page ${number}`}
      className="relative shrink-0 bg-paper shadow-raised"
      style={
        {
          width,
          height,
          // Read by pdf.js's text layer to size and place its text (index.css §5b).
          '--total-scale-factor': scale,
          '--scale-round-x': '1px',
          '--scale-round-y': '1px',
        } as React.CSSProperties
      }
    >
      {/* Under the drawing: seen while the page loads, or if it fails. */}
      <span className="absolute inset-0 grid place-items-center type-meta text-paper-foreground">
        {failed ? `Couldn't draw page ${number}` : number}
      </span>
      <div ref={canvasHost} className="absolute inset-0" />
      <div ref={textHost} className="absolute inset-0" />
    </div>
  )
})

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PdfPage } from './PdfPage'
import type { PdfPageInfo } from './usePdfDocument'

/** Space around and between pages, in CSS pixels. Used for both the styles and the layout math. */
const PADDING = 24
const GAP = 16

/** Where the reader "is": the page crossing this fraction of the desk's height. */
const READING_LINE = 0.35

export type PdfViewportHandle = {
  /** Scroll so the top of page `number` (1-based) is in view. */
  goToPage: (number: number) => void
}

type PdfViewportProps = {
  pages: readonly PdfPageInfo[]
  /** CSS pixels per PDF point. */
  scale: number
  /** The page to open at (from the URL), 1-based. */
  initialPage: number
  onPageChange: (number: number) => void
  ref?: React.Ref<PdfViewportHandle>
}

/**
 * Every page's top edge (CSS pixels from the top of the scrolling content).
 * All page sizes are known up front, so the layout is computed, not measured:
 * finding the current page or jumping to page 300 needs no DOM reads.
 */
function pageTops(heights: readonly number[]): number[] {
  const tops: number[] = []
  let y = PADDING
  for (const h of heights) {
    tops.push(y)
    y += h + GAP
  }
  return tops
}

/** The last page whose top is at or above `y` (binary search). */
function pageAt(tops: readonly number[], y: number): number {
  let lo = 0
  let hi = tops.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (tops[mid] <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

type Visible = { current: number; first: number; last: number }

/**
 * The desk: a scrolling column of pages.
 *
 * - Only pages within one screen of the visible area are drawn (`first`–`last`);
 *   the rest are empty boxes of the right size, so the scrollbar is honest and
 *   a 300-page paper costs no more memory than a 3-page one.
 * - The current page is the one crossing the reading line; it's reported up so
 *   the toolbar and the URL can show it.
 * - Zooming keeps the same spot of the same page under the reading line.
 */
export function PdfViewport({ pages, scale, initialPage, onPageChange, ref }: PdfViewportProps) {
  const scroller = useRef<HTMLDivElement>(null)

  const sizes = useMemo(() => pages.map((p) => ({ width: p.width * scale, height: p.height * scale })), [pages, scale])
  const tops = useMemo(() => pageTops(sizes.map((s) => s.height)), [sizes])

  const startIndex = Math.max(0, Math.min(pages.length - 1, initialPage - 1))
  // Start at the requested page, so it isn't reported as page 1 before the first measure.
  const [visible, setVisible] = useState<Visible>({ current: startIndex, first: startIndex, last: startIndex })
  // Where in the document the reading line is (page + fraction of it): what zoom preserves.
  // `across` is the horizontal center as a fraction of the content's width.
  const anchor = useRef({ page: startIndex, fraction: 0, across: 0.5 })

  const measure = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const line = el.scrollTop + el.clientHeight * READING_LINE
    const current = pageAt(tops, line)
    anchor.current = {
      page: current,
      fraction: Math.max(0, (line - tops[current]) / sizes[current].height),
      across: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
    }
    const first = pageAt(tops, el.scrollTop - el.clientHeight)
    const last = pageAt(tops, el.scrollTop + 2 * el.clientHeight)
    setVisible((v) => (v.current === current && v.first === first && v.last === last ? v : { current, first, last }))
  }, [tops, sizes])

  // On first layout and whenever the scale changes, put the anchor back under the
  // reading line. useLayoutEffect: this runs after React resizes the pages but
  // before the browser paints, so the jump is never seen.
  const opened = useRef(false)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const { page, fraction, across } = anchor.current
    if (!opened.current) {
      // First layout: open at the requested page, its top edge at the top of the desk.
      opened.current = true
      el.scrollTop = tops[page] - PADDING / 2
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
    } else {
      el.scrollTop = tops[page] + fraction * sizes[page].height - el.clientHeight * READING_LINE
      el.scrollLeft = across * el.scrollWidth - el.clientWidth / 2
    }
    measure()
  }, [tops, sizes, measure])

  // Scroll and resize: re-measure at most once per frame.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    el.addEventListener('scroll', schedule, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('scroll', schedule)
      observer.disconnect()
    }
  }, [measure])

  const currentPage = visible.current + 1
  useEffect(() => onPageChange(currentPage), [currentPage, onPageChange])

  useImperativeHandle(
    ref,
    () => ({
      goToPage(number) {
        const el = scroller.current
        if (!el) return
        const index = Math.max(0, Math.min(pages.length - 1, number - 1))
        // Instant, not smooth: a smooth scroll across 200 pages would draw every page on the way.
        el.scrollTo({ top: tops[index] - PADDING / 2 })
        // Measure now rather than on the next frame, so a second quick click on
        // Next / Previous counts from the page we just moved to.
        measure()
      },
    }),
    [pages.length, tops, measure],
  )

  return (
    <div
      ref={scroller}
      // Focusable so the keyboard can scroll it (arrows, Page Up/Down, Space, Home/End).
      tabIndex={0}
      aria-label="Document pages"
      className="relative min-h-0 flex-1 overflow-auto bg-muted focus-visible:outline-offset-[-2px]"
    >
      {/* w-max: wide pages make the desk scroll sideways; min-w-full: narrow ones stay centered. */}
      <div className="flex w-max min-w-full flex-col items-center" style={{ padding: PADDING, gap: GAP }}>
        {pages.map((info, i) => (
          <PdfPage
            key={i}
            page={info.page}
            number={i + 1}
            scale={scale}
            width={sizes[i].width}
            height={sizes[i].height}
            drawn={i >= visible.first && i <= visible.last}
          />
        ))}
      </div>
    </div>
  )
}

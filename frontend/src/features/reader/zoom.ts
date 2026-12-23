// Zoom, as pure functions.
//
// "100%" means actual size, as in other PDF readers: a PDF measures pages in
// points (72 per inch) and CSS in pixels (96 per inch), so at 100% one point is
// 96 / 72 = 1.333 CSS pixels. The Reader's `scale` is CSS pixels per point.

import { PixelsPerInch } from 'pdfjs-dist'

export type Zoom = { mode: 'fit-width' } | { mode: 'fit-page' } | { mode: 'custom'; percent: number }

export const ZOOM_STEPS = [25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400] as const
export const MIN_PERCENT = ZOOM_STEPS[0]
export const MAX_PERCENT = ZOOM_STEPS[ZOOM_STEPS.length - 1]

export const DEFAULT_ZOOM: Zoom = { mode: 'fit-width' }

/**
 * Room left around a fitted page: PdfViewport's padding (24px each side) plus
 * room for a vertical scrollbar (the desk is measured outside its scroller),
 * so "Fit width" never causes a horizontal scrollbar.
 */
const FIT_MARGIN = 48 + 18

/** Fit modes may go below the smallest step: a letter page on a phone fits at ~40%. */
const MIN_FIT_PERCENT = 10

/**
 * The zoom as a percentage, given the desk's size and the reference page's size
 * at 100% (in points).
 */
export function zoomPercent(zoom: Zoom, desk: { width: number; height: number }, page: { width: number; height: number }): number {
  if (zoom.mode === 'custom') return zoom.percent
  const toCss = PixelsPerInch.PDF_TO_CSS_UNITS
  const byWidth = (desk.width - FIT_MARGIN) / (page.width * toCss)
  const fit = zoom.mode === 'fit-width' ? byWidth : Math.min(byWidth, (desk.height - FIT_MARGIN) / (page.height * toCss))
  return Math.min(MAX_PERCENT, Math.max(MIN_FIT_PERCENT, fit * 100))
}

/** CSS pixels per PDF point at this percentage. */
export function scaleFor(percent: number): number {
  return (percent / 100) * PixelsPerInch.PDF_TO_CSS_UNITS
}

/** The next step up or down from the current percentage (which may sit between steps after fitting). */
export function stepZoom(percent: number, direction: 1 | -1): Zoom {
  const next =
    direction === 1
      ? ZOOM_STEPS.find((step) => step > percent + 0.5)
      : [...ZOOM_STEPS].reverse().find((step) => step < percent - 0.5)
  return { mode: 'custom', percent: next ?? (direction === 1 ? MAX_PERCENT : MIN_PERCENT) }
}

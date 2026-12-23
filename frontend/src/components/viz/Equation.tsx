import 'katex/dist/katex.min.css'
import katex from 'katex'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'

/**
 * A formula rendered with KaTeX: HTML for the eye and MathML for screen readers. The TeX
 * comes from our own code (constants, plus numbers formatted by `texNumber`), never from
 * user input, and KaTeX's `trust` stays off, so it can't emit links or raw HTML. It inherits
 * the text color, so it works in both themes.
 */
export function Equation({ tex, display = true, className }: { tex: string; display?: boolean; className?: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: display, output: 'htmlAndMathml', throwOnError: true, trust: false, strict: 'error' }), [tex, display])
  return display ? (
    // A long formula scrolls sideways on narrow screens instead of overflowing the panel.
    <div className={cn('equation overflow-x-auto overflow-y-hidden text-foreground', className)} dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span className={cn('equation text-foreground', className)} dangerouslySetInnerHTML={{ __html: html }} />
  )
}

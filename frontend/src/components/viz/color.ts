// Data colors as CSS, mixed from the theme's data tokens (index.css "Data colors"), so a
// chart follows the theme without any hex value in a component. See docs/DESIGN_SYSTEM.md.

/** Categorical slots in their fixed order. Never cycled: a fourth series needs another encoding. */
export const SERIES = ['var(--data-1)', 'var(--data-2)', 'var(--data-3)'] as const

const clamp01 = (t: number) => Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0))

/** Sequential (magnitude): t = 0 recedes toward the surface, t = 1 is the strongest step. */
export function sequential(t: number): string {
  return `color-mix(in oklab, var(--seq-hi) ${(clamp01(t) * 100).toFixed(1)}%, var(--seq-lo))`
}

/** Diverging (sign): t in [−1, 1]; 0 is the neutral midpoint, −1 and 1 the two poles. */
export function diverging(t: number): string {
  const v = Math.max(-1, Math.min(1, Number.isFinite(t) ? t : 0))
  const pole = v < 0 ? 'var(--div-neg)' : 'var(--div-pos)'
  return `color-mix(in oklab, ${pole} ${(Math.abs(v) * 100).toFixed(1)}%, var(--div-mid))`
}

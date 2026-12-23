// Formatting values for TeX strings (components/viz/Equation.tsx renders them).

/** A number for TeX: fixed decimals, scientific notation when very small or very large,
 * and a real minus sign. */
export function texNumber(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return value > 0 ? String.raw`\infty` : value < 0 ? String.raw`-\infty` : String.raw`\text{undefined}`
  if (value !== 0 && (Math.abs(value) < 10 ** -digits || Math.abs(value) >= 1e6)) {
    const exponent = Math.floor(Math.log10(Math.abs(value)))
    const mantissa = value / 10 ** exponent
    return `${mantissa.toFixed(2)} \\times 10^{${exponent}}`
  }
  return String(Number(value.toFixed(digits)))
}

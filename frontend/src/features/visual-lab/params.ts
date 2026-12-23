// A visualization's parameters, declared once as specs. The framework renders their
// controls, keeps their values in the URL (so a configuration can be shared and Back
// restores it), validates what it reads there, and resets them. Pure: no React, so it is
// tested with Node's test runner (params.test.ts).

type Common = {
  label: string
  /** One line under the control: what changing it does. */
  hint?: string
  /** Show the control only when this holds (e.g. a surface-specific setting). */
  when?: (values: Record<string, ParamValue>) => boolean
}

export type NumberParam = Common & {
  kind: 'number'
  min: number
  max: number
  /** Snap linear values to this step. Log sliders keep `digits` significant digits instead. */
  step: number
  default: number
  scale?: 'linear' | 'log'
  /** Digits after the decimal point shown (linear) or significant digits (log). */
  digits?: number
  unit?: string
}

export type ChoiceParam = Common & {
  kind: 'choice'
  options: readonly { value: string; label: string }[]
  default: string
}

export type ToggleParam = Common & {
  kind: 'toggle'
  default: boolean
}

export type ParamSpec = NumberParam | ChoiceParam | ToggleParam
export type ParamSpecs = Record<string, ParamSpec>
export type ParamValue = number | string | boolean

export type Values<S extends ParamSpecs> = {
  [K in keyof S]: S[K] extends NumberParam ? number : S[K] extends ToggleParam ? boolean : string
}

export function defaults<S extends ParamSpecs>(specs: S): Values<S> {
  return Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, spec.default])) as Values<S>
}

/** Clamp to the range, then snap: to the step (linear) or to significant digits (log). */
export function normalizeNumber(spec: NumberParam, value: number): number {
  if (!Number.isFinite(value)) return spec.default
  const clamped = Math.min(spec.max, Math.max(spec.min, value))
  if (spec.scale === 'log') return Number(clamped.toPrecision(spec.digits ?? 3))
  const snapped = spec.min + Math.round((clamped - spec.min) / spec.step) * spec.step
  // Remove floating-point noise (0.1 + 0.2) by rounding to the step's decimals.
  const decimals = Math.max(0, -Math.floor(Math.log10(spec.step)) + 1)
  return Math.min(spec.max, Number(snapped.toFixed(decimals)))
}

/** Read values from a query string. Anything missing, malformed or out of range falls back
 * to the default or the nearest allowed value: a URL is user input. */
export function parseParams<S extends ParamSpecs>(specs: S, search: URLSearchParams): Values<S> {
  const values: Record<string, ParamValue> = {}
  for (const [key, spec] of Object.entries(specs)) {
    const raw = search.get(key)
    if (raw === null || raw === '') {
      values[key] = spec.default
    } else if (spec.kind === 'number') {
      values[key] = normalizeNumber(spec, Number(raw))
    } else if (spec.kind === 'choice') {
      values[key] = spec.options.some((o) => o.value === raw) ? raw : spec.default
    } else {
      values[key] = raw === '1' ? true : raw === '0' ? false : spec.default
    }
  }
  return values as Values<S>
}

/** The query string for these values: only values that differ from the defaults are
 * written, and keys that aren't parameters are kept. */
export function serializeParams(specs: ParamSpecs, values: Record<string, ParamValue>, base: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(base)
  for (const [key, spec] of Object.entries(specs)) {
    const value = values[key]
    if (value === undefined || value === spec.default) next.delete(key)
    else next.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
  }
  return next
}

export function isDefault(specs: ParamSpecs, values: Record<string, ParamValue>): boolean {
  return Object.entries(specs).every(([key, spec]) => values[key] === spec.default)
}

// A log slider moves through exponents: the range input runs 0..LOG_STEPS.
export const LOG_STEPS = 1000

export function toSlider(spec: NumberParam, value: number): number {
  if (spec.scale !== 'log') return value
  const [lo, hi] = [Math.log10(spec.min), Math.log10(spec.max)]
  return Math.round(((Math.log10(value) - lo) / (hi - lo)) * LOG_STEPS)
}

export function fromSlider(spec: NumberParam, position: number): number {
  if (spec.scale !== 'log') return normalizeNumber(spec, position)
  const [lo, hi] = [Math.log10(spec.min), Math.log10(spec.max)]
  return normalizeNumber(spec, 10 ** (lo + (position / LOG_STEPS) * (hi - lo)))
}

/** A number as the control shows it. */
export function formatParam(spec: NumberParam, value: number): string {
  if (spec.scale === 'log') return String(Number(value.toPrecision(spec.digits ?? 3)))
  return value.toFixed(spec.digits ?? Math.max(0, -Math.floor(Math.log10(spec.step))))
}

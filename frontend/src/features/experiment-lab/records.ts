// Pure logic for the Experiment Lab (no React; tested in records.test.ts): reading what a
// user types into parameters and curves, and comparing recorded runs.
//
// A comparison only ever shows what was recorded. "Best" needs the metric's goal (higher or
// lower is better) and two or more recorded values; nothing is estimated or filled in.

import type { Goal, MetricGoal, MetricPoint, ParameterValue, ReportedStatus, Run, RunStatus, Template, TemplateParam } from './types.ts'

/** The statuses a user can report (a reported run is never "queued"). */
export const RUN_STATUSES: ReportedStatus[] = ['planned', 'running', 'completed', 'failed', 'cancelled']
export const FINISHED: ReadonlySet<RunStatus> = new Set(['completed', 'failed', 'cancelled'])
/** The palette has three categorical colors, so a chart compares at most three runs' curves. */
export const MAX_CURVE_RUNS = 3

export const isFinished = (status: RunStatus) => FINISHED.has(status)
/** Waiting for, or in, an execution: the page polls while any run is. */
export const isActive = (status: RunStatus) => status === 'queued' || status === 'running'
/** Has (or may have) produced results: planned and queued runs haven't started. */
export const hasStarted = (status: RunStatus) => status !== 'planned' && status !== 'queued'

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/**
 * A typed parameter value from text: `true` / `false` are booleans, numbers are numbers,
 * anything else is text. Quotes keep text that looks like a number ("3" stays text).
 */
export function parseParameterValue(text: string): ParameterValue {
  const trimmed = text.trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (NUMBER.test(trimmed)) {
    const value = Number(trimmed)
    // Outside the safe-integer range a number can't be stored exactly: keep it as text.
    if (Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return value
    return trimmed
  }
  const quoted = /^"(.*)"$/s.exec(trimmed)
  return quoted ? quoted[1] : trimmed
}

/** The text to edit a value as, which parses back to the same value and type. */
export function formatParameterValue(value: ParameterValue): string {
  if (typeof value !== 'string') return String(value)
  return parseParameterValue(value) === value ? value : `"${value}"`
}

export function parameterKind(value: ParameterValue): 'number' | 'boolean' | 'text' {
  return typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text'
}

export type CurveParse = { points: MetricPoint[]; errors: { line: number; text: string; reason: string }[] }

/**
 * A curve from pasted text: one `step,value` per line (commas, tabs or spaces). A first
 * line that isn't numbers is taken as a header (`step,loss`). Blank lines are skipped.
 */
export function parseCurve(text: string): CurveParse {
  const points: MetricPoint[] = []
  const errors: CurveParse['errors'] = []
  const seen = new Set<number>()
  const lines = text.split(/\r?\n/)
  lines.forEach((raw, index) => {
    const line = raw.trim()
    if (!line) return
    const cells = line.split(/[,\t;]\s*|\s+/).filter(Boolean)
    const numeric = cells.length === 2 && cells.every((c) => NUMBER.test(c))
    if (!numeric) {
      const isHeader = points.length === 0 && errors.length === 0 && cells.every((c) => !NUMBER.test(c))
      if (!isHeader) errors.push({ line: index + 1, text: line, reason: 'Expected a step and a value' })
      return
    }
    const step = Number(cells[0])
    const value = Number(cells[1])
    if (!Number.isInteger(step) || step < 0) errors.push({ line: index + 1, text: line, reason: 'A step is a whole number, 0 or more' })
    else if (!Number.isFinite(value)) errors.push({ line: index + 1, text: line, reason: 'The value isn’t a finite number' })
    else if (seen.has(step)) errors.push({ line: index + 1, text: line, reason: `Step ${step} appears twice` })
    else {
      seen.add(step)
      points.push({ step, value })
    }
  })
  points.sort((a, b) => a.step - b.step)
  return { points, errors }
}

export function formatCurve(points: MetricPoint[]): string {
  return points.map((p) => `${p.step},${p.value}`).join('\n')
}

/** A number for reading: six significant digits, no trailing zeros, no exponent below 1e6. */
export function formatNumber(value: number): string {
  if (value === 0) return '0'
  const abs = Math.abs(value)
  if (abs >= 1e6 || abs < 1e-4) return value.toExponential(3).replace(/\.?0+e/, 'e')
  return String(Number(value.toPrecision(6)))
}

export type ParameterRow = { name: string; values: (ParameterValue | undefined)[]; differs: boolean }

/** Every parameter across the runs, in the order they first appear, with whether they differ. */
export function parameterTable(runs: Run[]): ParameterRow[] {
  const names: string[] = []
  for (const run of runs) for (const p of run.parameters) if (!names.includes(p.name)) names.push(p.name)
  return names.map((name) => {
    const values = runs.map((run) => run.parameters.find((p) => p.name === name)?.value)
    // Compared with their types: 1 and "1" and true differ.
    const keys = new Set(values.map((v) => (v === undefined ? 'missing' : `${typeof v}:${String(v)}`)))
    return { name, values, differs: keys.size > 1 }
  })
}

/** The metrics to show: the experiment's own, in its order, then any others recorded, by name. */
export function metricNames(defined: MetricGoal[], runs: Run[]): string[] {
  const names = defined.map((m) => m.name)
  const others = new Set<string>()
  for (const run of runs) for (const m of run.metrics) if (!names.includes(m.name)) others.add(m.name)
  return [...names, ...[...others].sort((a, b) => a.localeCompare(b))]
}

export type MetricComparison = {
  name: string
  goal: Goal | null
  entries: { runId: string; runName: string; value: number }[]
  /** Runs without a final value for this metric. */
  missing: string[]
  /** The best recorded value's runs (ties share it); null without a goal or two values. */
  best: string[] | null
  min: number
  max: number
}

export function compareMetric(runs: Run[], name: string, goal: Goal | null): MetricComparison {
  const entries: MetricComparison['entries'] = []
  const missing: string[] = []
  for (const run of runs) {
    const value = run.metrics.find((m) => m.name === name)?.value
    if (value === null || value === undefined) missing.push(run.name)
    else entries.push({ runId: run.id, runName: run.name, value })
  }
  const values = entries.map((e) => e.value)
  const min = values.length ? Math.min(...values) : 0
  const max = values.length ? Math.max(...values) : 0
  let best: string[] | null = null
  if (goal && entries.length >= 2 && min !== max) {
    const target = goal === 'higher' ? max : min
    best = entries.filter((e) => e.value === target).map((e) => e.runId)
  }
  return { name, goal, entries, missing, best, min, max }
}

/** The runs that recorded a curve for this metric. */
export function runsWithCurve(runs: Run[], name: string): Run[] {
  return runs.filter((run) => (run.metrics.find((m) => m.name === name)?.points.length ?? 0) > 0)
}

/** "3 h 12 min", "45 s": how long a run took, from its reported times. */
export function duration(startedAt: string | null, completedAt: string | null): string | null {
  if (!startedAt || !completedAt) return null
  const seconds = Math.round((Date.parse(completedAt) - Date.parse(startedAt)) / 1000)
  if (!Number.isFinite(seconds) || seconds < 0) return null
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
  return `${Math.round(hours / 24)} days`
}

/** A `datetime-local` input's value (local time, no zone) for an ISO time, and back. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null
  const d = new Date(value) // a zone-less date-time is read as local time
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export type ParameterLines = { parameters: { name: string; value: ParameterValue }[]; errors: { line: number; text: string }[] }

/**
 * Parameters pasted from a config or a command line, one per line: `lr = 0.001`,
 * `lr: 0.001` or `--lr 0.001` (`--flag` alone is `true`). `#` starts a comment.
 * A name given twice keeps its last value, as config files and argument parsers do.
 */
export function parseParameterLines(text: string): ParameterLines {
  const found = new Map<string, ParameterValue>()
  const errors: ParameterLines['errors'] = []
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.replace(/\s+#.*$|^#.*$/, '').trim()
    if (!line) return
    const flag = /^--?([A-Za-z_][\w.-]*)(?:[\s=]+(.+))?$/.exec(line)
    const pair = /^([^=:\s][^=:]*?)\s*[=:]\s*(.*)$/.exec(line)
    const match = flag ?? pair
    if (!match) {
      errors.push({ line: index + 1, text: line })
      return
    }
    const name = match[1].trim()
    const value = match[2] === undefined ? true : parseParameterValue(match[2].replace(/,$/, ''))
    found.delete(name) // re-insert: a repeated name moves to where it was last given
    found.set(name, value)
  })
  return { parameters: [...found].map(([name, value]) => ({ name, value })), errors }
}

// --- execution (Session 4.8) ---------------------------------------------------------

export type TemplateField = { ok: true; value: number | string } | { ok: false; error: string }

/**
 * A template parameter's value from the form's text, checked like the server checks it
 * (the server checks again: this is for messages while typing, not for safety).
 */
export function parseTemplateValue(param: TemplateParam, text: string): TemplateField {
  if (param.kind === 'choice') {
    return param.choices.includes(text) ? { ok: true, value: text } : { ok: false, error: `Choose one of ${param.choices.join(', ')}.` }
  }
  const trimmed = text.trim()
  if (!NUMBER.test(trimmed)) return { ok: false, error: 'Enter a number.' }
  const value = Number(trimmed)
  if (param.kind === 'int' && !Number.isInteger(value)) return { ok: false, error: 'Enter a whole number.' }
  if (param.minimum !== null && param.maximum !== null && (value < param.minimum || value > param.maximum)) {
    return { ok: false, error: `Between ${formatNumber(param.minimum)} and ${formatNumber(param.maximum)}.` }
  }
  return { ok: true, value }
}

/** The form's starting text per parameter: the template's defaults, or a run's values to run again. */
export function templateTexts(template: Template, from?: Run): Record<string, string> {
  const given = new Map(from?.parameters.map((p) => [p.name, p.value]))
  return Object.fromEntries(
    template.params.map((p) => {
      const value = given.get(p.name)
      return [p.name, String(value !== undefined && typeof value !== 'boolean' ? value : p.default)]
    }),
  )
}

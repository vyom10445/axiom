// The instrument's five scales, from the gradient_descent template's real parameters
// (backend/app/execution/templates/__init__.py), and where a value sits on its ring.
// Pure, and without aliases: Node's test runner loads this file.

type Scale =
  | { name: string; kind: 'choice'; choices: string[] }
  | { name: string; kind: 'linear' | 'log'; min: number; max: number; ticks: number[]; labels: number[] }

const TURN = Math.PI * 2
/** A number line bent round a ring leaves a gap between its ends, or 1 would sit on 0.00001. */
const SPAN = TURN * (330 / 360)

const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Number((from + i * step).toPrecision(6)))
const DECADES = [1e-5, 1e-4, 1e-3, 1e-2, 1e-1]

/** Outermost first. An experiment here changes only the first two; the others hold still. */
export const DIALS: Scale[] = [
  { name: 'optimizer', kind: 'choice', choices: ['sgd', 'momentum', 'adam'] },
  { name: 'learning_rate', kind: 'log', min: 1e-5, max: 1, ticks: [...DECADES.flatMap((d) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => Number((n * d).toPrecision(6)))), 1], labels: [...DECADES, 1] },
  { name: 'momentum', kind: 'linear', min: 0, max: 0.99, ticks: range(0, 0.99, 0.01), labels: range(0, 0.9, 0.1) },
  { name: 'steps', kind: 'linear', min: 10, max: 5000, ticks: [10, ...range(100, 5000, 100)], labels: range(1000, 5000, 1000) },
  { name: 'function', kind: 'choice', choices: ['quadratic', 'rosenbrock'] },
]

/** Radians from the start of the ring. */
export function angleOf(dial: Scale, value: number | string): number {
  if (dial.kind === 'choice') return (dial.choices.indexOf(String(value)) / dial.choices.length) * TURN
  const at = dial.kind === 'log' ? (v: number) => Math.log(v) : (v: number) => v
  return ((at(Number(value)) - at(dial.min)) / (at(dial.max) - at(dial.min))) * SPAN
}

export const ticksOf = (dial: Scale) => (dial.kind === 'choice' ? dial.choices : dial.ticks)
export const labelsOf = (dial: Scale): (string | number)[] => (dial.kind === 'choice' ? dial.choices : dial.labels)

/** A run's bead sits in its optimizer's third of the outer ring, placed there by learning rate. */
export function beadAngle(optimizer: string, learningRate: number, rates: number[]): number {
  const [low, high] = [Math.log(Math.min(...rates)), Math.log(Math.max(...rates))]
  const along = (Math.log(learningRate) - low) / (high - low) - 0.5
  return angleOf(DIALS[0], optimizer) + along * TURN * (76 / 360)
}

import type { ParamSpecs } from '../../params.ts'

export const SURFACE_OPTIONS = [
  { value: 'bowl', label: 'Stretched bowl' },
  { value: 'double-well', label: 'Two valleys' },
  { value: 'rosenbrock', label: 'Curved valley' },
] as const

export const SPECS = {
  surface: { kind: 'choice', label: 'Loss surface', options: SURFACE_OPTIONS, default: 'bowl' },
  k: {
    kind: 'number',
    label: 'Stretch k',
    min: 1,
    max: 50,
    step: 1,
    default: 10,
    hint: 'How many times steeper the bowl is along y than along x (its condition number).',
    when: (v) => v.surface === 'bowl',
  },
  rate: {
    kind: 'number',
    label: 'Learning rate η',
    min: 0.0001,
    max: 2,
    step: 0.0001,
    default: 0.15,
    scale: 'log',
    digits: 2,
    hint: 'How far each step moves along the negative gradient. The slider is logarithmic.',
  },
  momentum: {
    kind: 'number',
    label: 'Momentum β',
    min: 0,
    max: 0.99,
    step: 0.01,
    default: 0,
    hint: 'How much of the previous step carries into the next. 0 is plain gradient descent.',
  },
  x0: { kind: 'number', label: 'Start x', min: -5, max: 5, step: 0.05, default: -4, hint: 'Or click the surface to start there.' },
  y0: { kind: 'number', label: 'Start y', min: -5, max: 5, step: 0.05, default: 2 },
} satisfies ParamSpecs

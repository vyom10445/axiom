import type { ParamSpecs } from '../../params.ts'

export const SPECS = {
  x1: { kind: 'number', label: 'Input x₁', min: -2, max: 2, step: 0.05, default: 1, hint: 'Or drag the point on the input map.' },
  x2: { kind: 'number', label: 'Input x₂', min: -2, max: 2, step: 0.05, default: -0.5 },
  activation: {
    kind: 'choice',
    label: 'Hidden activation σ',
    options: [
      { value: 'relu', label: 'ReLU' },
      { value: 'sigmoid', label: 'Sigmoid' },
      { value: 'tanh', label: 'tanh' },
    ],
    default: 'relu',
  },
} satisfies ParamSpecs

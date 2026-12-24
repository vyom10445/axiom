import type { ParamSpecs } from '../../params.ts'

export const SPECS = {
  sentence: {
    kind: 'choice',
    label: 'Sentence',
    options: [
      { value: 'cat', label: 'The cat sat…' },
      { value: 'robot', label: 'The robot lifted…' },
    ],
    default: 'cat',
  },
  head: {
    kind: 'choice',
    label: 'Attention head',
    options: [
      { value: 'reference', label: 'Pronoun to noun' },
      { value: 'subject', label: 'Verb to subject' },
      { value: 'none', label: 'Untrained' },
    ],
    default: 'reference',
    hint: 'Each head has its own query and key weights, so it looks for something different.',
  },
  sharpness: {
    kind: 'number',
    label: 'Query scale s',
    min: 0,
    max: 4,
    step: 0.1,
    default: 1,
    hint: 'Multiplies the query weights. Larger scores make the softmax pick fewer tokens; 0 makes every score 0.',
  },
  scaled: { kind: 'toggle', label: 'Divide scores by √dₖ', default: true, hint: 'The Transformer’s scaling, which keeps scores from growing with the vector size.' },
  causal: { kind: 'toggle', label: 'Causal mask', default: false, hint: 'Each token may only attend to itself and earlier tokens, as in a language model generating text.' },
} satisfies ParamSpecs

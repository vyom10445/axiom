import type { ParamSpecs } from '../../params.ts'

export const PARTS = [
  { value: 'tokens', label: 'Tokens' },
  { value: 'embedding', label: 'Token embedding' },
  { value: 'position', label: 'Positional encoding' },
  { value: 'norm', label: 'Layer normalization' },
  { value: 'attention', label: 'Masked multi-head attention' },
  { value: 'residual', label: 'Residual connection' },
  { value: 'ffn', label: 'Feed-forward network' },
  { value: 'output', label: 'Output projection and softmax' },
] as const

export const SPECS = {
  part: { kind: 'choice', label: 'Component', options: PARTS, default: 'embedding' },
  dModel: { kind: 'number', label: 'Model width d_model', min: 64, max: 2048, step: 64, default: 768, hint: 'The length of every token’s vector between blocks.' },
  heads: { kind: 'number', label: 'Attention heads h', min: 1, max: 32, step: 1, default: 12, hint: 'd_model must divide evenly by h: each head gets d_model / h dimensions.' },
  layers: { kind: 'number', label: 'Blocks N', min: 1, max: 48, step: 1, default: 12 },
  ffMult: { kind: 'number', label: 'Feed-forward width ×', min: 1, max: 8, step: 1, default: 4, hint: 'd_ff = × · d_model. 4 in the original Transformer and GPT-2.' },
  vocab: { kind: 'number', label: 'Vocabulary size V', min: 1000, max: 256000, step: 1, default: 50257 },
  context: { kind: 'number', label: 'Context length n_ctx', min: 128, max: 8192, step: 128, default: 1024 },
  positional: {
    kind: 'choice',
    label: 'Positions',
    options: [
      { value: 'learned', label: 'Learned (GPT-2)' },
      { value: 'sinusoidal', label: 'Sinusoidal (2017)' },
    ],
    default: 'learned',
  },
  tied: { kind: 'toggle', label: 'Tie input and output embeddings', default: true, hint: 'Reuse the embedding matrix as the output projection, as GPT-2 does.' },
} satisfies ParamSpecs

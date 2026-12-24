import type { ParamSpecs } from '../../params.ts'

export const STAGES = [
  { value: 'ingest', label: 'Ingest' },
  { value: 'chunk', label: 'Chunk' },
  { value: 'embed', label: 'Embed' },
  { value: 'retrieve', label: 'Retrieve' },
  { value: 'augment', label: 'Augment' },
  { value: 'generate', label: 'Generate' },
] as const

export const SPECS = {
  stage: { kind: 'choice', label: 'Stage', options: STAGES, default: 'ingest' },
  chunkSize: { kind: 'number', label: 'Chunk size', min: 15, max: 200, step: 5, default: 50, unit: 'words', hint: 'Whole sentences are packed into a chunk up to this many words.' },
  overlap: { kind: 'number', label: 'Overlap', min: 0, max: 60, step: 5, default: 10, unit: 'words', hint: 'The last sentences of a chunk, up to this many words, start the next one.' },
  topK: { kind: 'number', label: 'Passages retrieved k', min: 1, max: 8, step: 1, default: 3 },
  minScore: { kind: 'number', label: 'Minimum similarity', min: 0, max: 0.6, step: 0.01, default: 0.05, hint: 'Chunks scoring below this are never retrieved, however few pass.' },
  budget: { kind: 'number', label: 'Context budget', min: 300, max: 4000, step: 100, default: 1500, unit: 'characters', hint: 'How much retrieved text the prompt may hold.' },
} satisfies ParamSpecs

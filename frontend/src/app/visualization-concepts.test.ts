import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SPECS as FORWARD } from '../features/visual-lab/viz/forward-pass/spec.ts'
import { SPECS as DESCENT } from '../features/visual-lab/viz/gradient-descent/spec.ts'
import { SPECS as RAG } from '../features/visual-lab/viz/rag-pipeline/spec.ts'
import { SPECS as ATTENTION } from '../features/visual-lab/viz/self-attention/spec.ts'
import { SPECS as TRANSFORMER } from '../features/visual-lab/viz/transformer/spec.ts'
import { type AnalysisLike, CONCEPTS, inlineName, namedMethods, recommendVisualizations, VIZ_IDS } from './visualization-concepts.ts'

type Item = AnalysisLike['sections'][number]['items'][number]
const item = (text: string, extra: Partial<Item> = {}): Item => ({ text, label: null, status: 'stated', sources: [1], ...extra })
const analysis = (sections: Record<string, Item[]>): AnalysisLike => ({
  sections: Object.entries(sections).map(([key, items]) => ({ key, title: key, items })),
  passages: [
    { number: 1, page_label: 'p. 2' },
    { number: 2, page_label: 'pp. 3–4' },
  ],
})
const ids = (a: AnalysisLike) => recommendVisualizations(a).map((r) => r.viz)

// Items of a real stored analysis ("Attention Is All You Need", analyzed in this project).
const ATTENTION_PAPER = analysis({
  contributions: [item('The paper proposes the Transformer, a new simple network architecture based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.', { label: 'Transformer' })],
  methodology: [
    item('The Transformer uses an encoder-decoder structure composed of stacked self-attention and point-wise, fully connected layers, using byte-pair encoding or word-piece vocabularies, residual dropout, and label smoothing during training.', { label: 'Transformer', sources: [1, 2] }),
  ],
  models_and_techniques: [
    item('The Transformer is a sequence transduction model relying entirely on self-attention, employing multi-head attention with 8 parallel attention layers.', { label: 'Transformer' }),
    item('ByteNet is a model compared against the Transformer for machine translation.', { label: 'ByteNet' }),
    item('ConvS2S is a convolutional sequence-to-sequence model compared against the Transformer.', { label: 'ConvS2S' }),
  ],
  key_findings: [item('The big Transformer model achieves 28.4 BLEU on the WMT 2014 English-to-German translation task.')],
  future_directions: [item('The authors plan to investigate local, restricted attention mechanisms to efficiently handle large inputs and outputs.')],
})

test('the attention paper: self-attention and the Transformer, shown directly; nothing unrelated', () => {
  const recs = recommendVisualizations(ATTENTION_PAPER)
  assert.deepEqual(recs.map((r) => r.viz).slice(0, 2).sort(), ['self-attention', 'transformer'])
  assert.ok(recs.every((r) => r.fit === 'shows'))
  assert.ok(!ids(ATTENTION_PAPER).includes('gradient-descent'))
  assert.ok(!ids(ATTENTION_PAPER).includes('rag-pipeline'))
  // "point-wise, fully connected layers" is a real match for the forward pass, ranked after.
  assert.equal(recs.at(-1)!.viz, 'forward-pass')
  const transformer = recs.find((r) => r.viz === 'transformer')!
  assert.deepEqual(transformer.concepts.map((m) => m.concept.id), ['transformer', 'tokenization'])
  assert.equal(transformer.query, '', 'the core concept opens the visualization at its start')
})

test('evidence quotes the item, its aspect, what matched and its pages', () => {
  const attention = recommendVisualizations(ATTENTION_PAPER).find((r) => r.viz === 'self-attention')!
  const self = attention.concepts.find((m) => m.concept.id === 'self-attention')!
  assert.equal(self.evidence[0].aspectTitle, 'methodology')
  assert.equal(self.evidence[0].matched, 'self-attention')
  assert.deepEqual(self.evidence[0].pages, ['p. 2', 'pp. 3–4'])
})

test('only methods count: results, limitations and future plans are not scanned', () => {
  const recs = recommendVisualizations(analysis({ future_directions: [item('We plan to use retrieval-augmented generation with self-attention.')], key_findings: [item('Adam with a learning rate of 3e-4 worked best.')] }))
  assert.deepEqual(recs, [])
})

test('unsupported items are never evidence', () => {
  assert.deepEqual(ids(analysis({ methodology: [item('We use self-attention.', { status: 'unsupported' })] })), [])
})

test('a paper none of the visualizations covers gets none, and says what it named', () => {
  const cnn = analysis({
    methodology: [item('A ResNet-50 convolutional neural network is trained on ImageNet with random crops.')],
    models_and_techniques: [item('ResNet-50 is the backbone.', { label: 'ResNet-50' }), item('Random cropping augments the data.', { label: 'Random crops' })],
  })
  assert.deepEqual(recommendVisualizations(cnn), [])
  assert.deepEqual(namedMethods(cnn), ['ResNet-50', 'Random crops'])
})

test('a RAG paper: the pipeline first, the generator model as a Transformer', () => {
  const recs = recommendVisualizations(
    analysis({
      contributions: [item('We introduce retrieval-augmented generation models that combine a pre-trained retriever with a seq2seq generator.')],
      models_and_techniques: [item('A dense passage retriever (DPR) retrieves documents and BART generates the answer.', { label: 'DPR' })],
    }),
  )
  assert.equal(recs[0].viz, 'rag-pipeline')
  assert.deepEqual(recs[0].concepts.map((m) => m.concept.id), ['rag', 'dense-retrieval'])
  assert.ok(recs.some((r) => r.viz === 'transformer'))
})

test('a model mentioned only as a baseline is background, ranked last', () => {
  const recs = recommendVisualizations(
    analysis({
      methodology: [item('A convolutional network is trained with stochastic gradient descent and momentum.')],
      models_and_techniques: [item('BERT is a baseline the proposed model is compared against.', { label: 'BERT' })],
    }),
  )
  assert.deepEqual(recs.map((r) => [r.viz, r.fit]), [
    ['gradient-descent', 'shows'],
    ['transformer', 'background'],
  ])
  assert.ok(recs[1].concepts[0].evidence[0].baseline)
})

test('an optimizer built on gradient descent is background for it', () => {
  const [rec] = recommendVisualizations(analysis({ methodology: [item('Training uses the AdamW optimizer.')] }))
  assert.equal(rec.viz, 'gradient-descent')
  assert.equal(rec.fit, 'background')
})

test('patterns respect word boundaries and acronym case', () => {
  assert.deepEqual(ids(analysis({ methodology: [item('Adam Smith reviewed the overlapping ragged edges and roberta tokens.')] })), [])
  assert.deepEqual(ids(analysis({ methodology: [item('Weights are updated with Adam (Kingma and Ba).')] })), ['gradient-descent'])
  const roberta = recommendVisualizations(analysis({ methodology: [item('We fine-tune RoBERTa.')] }))[0]
  assert.equal(roberta.concepts[0].evidence[0].matched, 'RoBERTa')
  assert.deepEqual(ids(analysis({ methodology: [item('Residual dropout regularizes training.')] })), [])
})

test('a stated item outranks an inferred one', () => {
  const recs = recommendVisualizations(
    analysis({
      methodology: [item('The approach likely relies on a multilayer perceptron.', { status: 'inferred' }), item('Passages are retrieved with BM25.')],
    }),
  )
  assert.deepEqual(recs.map((r) => r.viz), ['rag-pipeline', 'forward-pass'])
})

test('a concept that opens a part of its visualization links there', () => {
  const [rec] = recommendVisualizations(analysis({ methodology: [item('Sinusoidal positional encodings are added to the inputs.')] }))
  assert.equal(rec.query, 'part=position')
})

test('every visualization has concepts it shows, and every link parameter exists in its spec', () => {
  const specs: Record<string, Record<string, { kind: string; options?: readonly { value: string }[] }>> = {
    'gradient-descent': DESCENT,
    'forward-pass': FORWARD,
    'self-attention': ATTENTION,
    transformer: TRANSFORMER,
    'rag-pipeline': RAG,
  }
  for (const id of VIZ_IDS) assert.ok(CONCEPTS.some((c) => c.viz === id && c.fit === 'shows'), id)
  for (const c of CONCEPTS) {
    for (const [key, value] of Object.entries(c.params ?? {})) {
      const spec = specs[c.viz][key]
      assert.ok(spec, `${c.id}: ${c.viz} has no parameter "${key}"`)
      if (spec.kind === 'choice') assert.ok(spec.options!.some((o) => o.value === value), `${c.id}: ${key}=${value}`)
      if (spec.kind === 'toggle') assert.ok(value === '1' || value === '0', `${c.id}: ${key}=${value}`)
    }
  }
  assert.equal(new Set(CONCEPTS.map((c) => c.id)).size, CONCEPTS.length)
})

test('concept names read correctly inside a sentence', () => {
  const byId = (id: string) => CONCEPTS.find((c) => c.id === id)!
  assert.equal(inlineName(byId('self-attention')), 'self-attention')
  assert.equal(inlineName(byId('sparse-retrieval')), 'TF-IDF and BM25')
  assert.equal(inlineName(byId('smooth-activations')), 'GELU and related activations')
  assert.equal(inlineName(byId('transformer')), 'the Transformer architecture')
})

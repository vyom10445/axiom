import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assemblePrompt, chunkText, cosine, retrieve, SAMPLE_TEXT, splitSentences, terms, tfidf, vectorizeQuery } from './math.ts'

const close = (a: number, b: number, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)

test('sentences keep exact offsets and skip abbreviations', () => {
  const text = 'Bees dance, e.g. the waggle dance. Dr. Frisch saw it!  Then more?'
  const s = splitSentences(text)
  assert.deepEqual(s.map((x) => x.text), ['Bees dance, e.g. the waggle dance.', 'Dr. Frisch saw it!', 'Then more?'])
  for (const x of s) assert.equal(text.slice(x.start, x.end), x.text)
})

test('chunks hold whole sentences, respect the size, and cover every sentence', () => {
  const sentences = splitSentences(SAMPLE_TEXT)
  for (const [size, overlap] of [[30, 0], [50, 10], [80, 25], [15, 5]]) {
    const chunks = chunkText(SAMPLE_TEXT, size, overlap)
    const covered = new Set(chunks.flatMap((c) => Array.from({ length: c.sentences[1] - c.sentences[0] + 1 }, (_, i) => c.sentences[0] + i)))
    assert.equal(covered.size, sentences.length, `size ${size}`)
    for (const c of chunks) {
      assert.ok(c.words <= size || c.sentences[0] === c.sentences[1] || c.words - c.overlapWords <= size, `chunk ${c.index} at size ${size} has ${c.words} words`)
      assert.equal(SAMPLE_TEXT.slice(c.start, c.end), c.text)
    }
  }
})

test('overlap repeats the end of one chunk at the start of the next', () => {
  const chunks = chunkText(SAMPLE_TEXT, 50, 25)
  assert.ok(chunks.length > 2)
  const repeated = chunks.slice(1).filter((c, i) => c.sentences[0] <= chunks[i].sentences[1])
  assert.ok(repeated.length > 0)
  for (const c of chunkText(SAMPLE_TEXT, 50, 0).slice(1)) assert.equal(c.overlapWords, 0)
})

test('chunking always ends, even when one sentence is longer than the size', () => {
  const chunks = chunkText('One two three four five six seven eight nine ten. Short one.', 3, 3)
  assert.deepEqual(chunks.map((c) => c.text), ['One two three four five six seven eight nine ten.', 'Short one.'])
})

test('terms drop stopwords and plurals', () => {
  assert.deepEqual(terms('How do the bees show directions?'), ['bee', 'show', 'direction'])
  assert.deepEqual(terms('glass'), ['glass'])
})

test('TF-IDF vectors have length 1 and a text is most similar to itself', () => {
  const v = tfidf(['bees dance on the comb', 'flowers have nectar', 'the dance shows direction'])
  for (const vec of v.vectors) close(Math.hypot(...vec.values()), 1)
  close(cosine(v.vectors[0], v.vectors[0]), 1)
  assert.equal(cosine(v.vectors[0], v.vectors[1]), 0)
  // A term in fewer chunks weighs more: "comb" (1 chunk) over "dance" (2 chunks).
  assert.ok(v.vectors[0].get('comb')! > v.vectors[0].get('dance')!)
})

test('retrieval ranks by cosine and keeps the first k at or above the minimum', () => {
  const chunks = chunkText(SAMPLE_TEXT, 50, 10)
  const v = tfidf(chunks.map((c) => c.text))
  const { vector } = vectorizeQuery('What is the tremble dance for?', v)
  const hits = retrieve(vector, v, 2, 0.05)
  assert.ok(chunks[hits[0].chunk].text.includes('tremble dance'))
  assert.ok(hits[0].shared.includes('tremble'))
  for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1].score >= hits[i].score)
  assert.equal(hits.filter((h) => h.retrieved).length, 2)
  assert.equal(retrieve(vector, v, 5, 0.99).filter((h) => h.retrieved).length, 0)
})

test('words no chunk contains are reported, not matched', () => {
  const v = tfidf(chunkText(SAMPLE_TEXT, 50, 10).map((c) => c.text))
  assert.deepEqual(vectorizeQuery('zebra stripes', v).unknown, ['zebra', 'stripe'])
  assert.equal(vectorizeQuery('zebra stripes', v).vector.size, 0)
})

test('the prompt holds retrieved passages in rank order within the budget', () => {
  const chunks = chunkText(SAMPLE_TEXT, 50, 10)
  const v = tfidf(chunks.map((c) => c.text))
  const hits = retrieve(vectorizeQuery('waggle dance direction distance', v).vector, v, 4, 0)
  const all = assemblePrompt('q', chunks, hits, 100_000)
  assert.deepEqual(all.included, hits.filter((h) => h.retrieved).map((h) => h.chunk))
  assert.ok(all.prompt.includes('[1] ' + chunks[all.included[0]].text))
  const tight = assemblePrompt('q', chunks, hits, chunks[all.included[0]].text.length)
  assert.equal(tight.included.length, 1)
  assert.ok(tight.contextChars <= chunks[all.included[0]].text.length)
  assert.ok(assemblePrompt('q', chunks, [], 1000).prompt.includes('(none'))
})

test('word matching misses synonyms: "threat" finds nothing the text calls "danger"', () => {
  const chunks = chunkText(SAMPLE_TEXT, 50, 10)
  const v = tfidf(chunks.map((c) => c.text))
  const threat = vectorizeQuery('How does a bee warn of a threat?', v)
  assert.ok(threat.unknown.includes('threat'))
  const top = (q: string) => chunks[retrieve(vectorizeQuery(q, v).vector, v, 3, 0.05)[0].chunk].text
  assert.ok(!top('How does a bee warn of a threat?').startsWith('A bee that meets danger'))
  assert.ok(top('How does a bee warn of danger?').includes('stop signal'))
})

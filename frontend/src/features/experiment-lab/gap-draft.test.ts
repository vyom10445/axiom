import assert from 'node:assert/strict'
import { test } from 'node:test'
import { draftFromGap, type GapSource } from './gap-draft.ts'

const AT = '2026-12-26T10:00:00Z'
const gap = { title: 'Long inputs', description: 'Neither tests them.', rationale: 'Both say so.', research_question: 'Does it hold at 8k tokens?', status: 'pattern' as const, sources: [{ letter: 'A' }, { letter: 'B' }, { letter: 'A' }] }
const analysis = (changes: Partial<GapSource['gaps'][number]> = {}): GapSource => ({
  generated_at: AT,
  papers: [
    { letter: 'A', paper_id: 'a', title: 'Paper one' },
    { letter: 'B', paper_id: 'b', title: 'Paper two' },
    { letter: 'C', paper_id: 'c', title: 'Paper three' },
  ],
  corpus: { workspace: { id: 'w', name: 'W' } },
  gaps: [{ ...gap, ...changes }],
})

test('the draft says where it came from and how the gap is known', () => {
  const draft = draftFromGap(analysis(), 0, AT, '26 December 2026')!
  assert.equal(draft.name, 'Long inputs')
  assert.equal(draft.workspace_id, 'w')
  assert.match(draft.description!, /found on 26 December 2026 across 3 papers\. Evidence level: a pattern across papers\./)
  assert.match(draft.description!, /Question: Does it hold at 8k tokens\?/)
  assert.match(draft.description!, /Papers it cites: Paper one; Paper two\./)
})

test('the hypothesis is never written for the researcher', () => {
  assert.equal('hypothesis' in draftFromGap(analysis(), 0, AT, 'd')!, false)
})

test('a paper is linked only when the gap rests on one', () => {
  assert.equal(draftFromGap(analysis(), 0, AT, 'd')!.paper_id, null)
  assert.equal(draftFromGap(analysis({ sources: [{ letter: 'B' }] }), 0, AT, 'd')!.paper_id, 'b')
})

test('an unsupported, missing or replaced gap makes no draft', () => {
  assert.equal(draftFromGap(analysis({ status: 'unsupported' }), 0, AT, 'd'), null)
  assert.equal(draftFromGap(analysis(), 4, AT, 'd'), null)
  assert.equal(draftFromGap(analysis(), Number.NaN, AT, 'd'), null)
  assert.equal(draftFromGap(analysis(), 0, '2026-12-25T10:00:00Z', 'd'), null)
})

test('the API limits are kept, and a missing question leaves no empty line', () => {
  const draft = draftFromGap(analysis({ title: 'x'.repeat(400), description: 'y'.repeat(9000), research_question: null }), 0, AT, 'd')!
  assert.equal(draft.name!.length, 200)
  assert.equal(draft.description!.length, 5000)
  assert.doesNotMatch(draft.description!, /Question|null/)
})

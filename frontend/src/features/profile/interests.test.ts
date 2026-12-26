import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addInterests, MAX_INTEREST_LENGTH, MAX_INTERESTS, SUGGESTED_INTERESTS } from './interests.ts'

test('commas separate interests, and spacing is tidied', () => {
  assert.deepEqual(addInterests(['Vision'], ' graph  networks, ,optimizers '), ['Vision', 'graph networks', 'optimizers'])
})

test('a repeat in another case is dropped and the list is not changed in place', () => {
  const list = ['GNNs']
  assert.deepEqual(addInterests(list, 'gnns, GNNS'), ['GNNs'])
  addInterests(list, 'new')
  assert.deepEqual(list, ['GNNs'])
})

test('the limits are the ones the API accepts', () => {
  const many = addInterests([], Array.from({ length: 20 }, (_, i) => `topic ${i}`).join(','))
  assert.equal(many.length, MAX_INTERESTS)
  assert.equal(addInterests([], 'x'.repeat(200))[0].length, MAX_INTEREST_LENGTH)
  assert.ok(SUGGESTED_INTERESTS.length < MAX_INTERESTS)
})

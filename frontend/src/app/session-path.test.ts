import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { safeNext, SIGN_IN, withNext } from './session-path.ts'

test('a path inside Axiom survives the round trip', () => {
  for (const path of ['/library', '/reader/0198?page=4', '/experiment-lab/1?run=2&view=compare#notes']) {
    const query = withNext(SIGN_IN, path).split('?next=')[1]
    assert.equal(safeNext(decodeURIComponent(query)), path)
  }
})

test('anything that leaves Axiom becomes the dashboard', () => {
  const hostile = ['https://evil.example', '//evil.example', '/\\evil.example', '\\\\evil.example', '/\t/evil.example', '/.//evil.example', 'javascript:alert(1)', 'library', '']
  for (const next of hostile) assert.equal(safeNext(next), '/app', JSON.stringify(next))
  assert.equal(safeNext(null), '/app')
})

test('signing in never leads back to signing in or to the landing page', () => {
  for (const next of ['/', '/signin', '/welcome?next=/library', '/signup?next=/library', '/x/../signin']) assert.equal(safeNext(next), '/app')
})

test('the dashboard is the default, and the same path as in modules.ts', () => {
  assert.equal(withNext(SIGN_IN, '/app'), '/signin')
  assert.match(readFileSync(new URL('./modules.ts', import.meta.url), 'utf8'), /APP_HOME = '\/app'/)
})

import type { Page } from '@playwright/test'

/** The accounts backend/tests/e2e_server.py creates. `reader` has a record of every kind: only
 *  look, because other tests are reading it at the same time. `writer` has the same, to change.
 *  `empty` has none, and `limited` has used today's AI requests. */
export type Account = 'reader' | 'writer' | 'empty' | 'limited'
export const ACCOUNTS: Account[] = ['reader', 'writer', 'empty', 'limited']
export const PASSWORD = 'a password for tests'

export const emailOf = (account: Account) => `${account}@example.org`
/** Where accounts.setup.ts keeps each account's session cookie. */
export const sessionOf = (account: Account) => `node_modules/.tmp/e2e/${account}.json`

const API = 'http://localhost:8001/api/v1'

/** Read from the API as the signed-in user. */
export async function get<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(API + path)
  if (!response.ok()) throw new Error(`${path}: ${response.status()}`)
  return (await response.json()) as T
}

/** The id of the account's first record in a list endpoint. */
export async function firstId(page: Page, path: string): Promise<string> {
  const { items } = await get<{ items: { id: string }[] }>(page, path)
  return items[0].id
}

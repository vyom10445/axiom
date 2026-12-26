import { readFile } from 'node:fs/promises'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { emailOf, firstId, get, PASSWORD, sessionOf } from './accounts.ts'

const API = 'http://localhost:8001/api/v1'

test('a new person signs up, adds a paper, searches it and asks about it', async ({ page, playwright }) => {
  // The paper: a PDF the test server made for another account.
  const reader = await playwright.request.newContext({ storageState: sessionOf('reader') })
  const { items } = await (await reader.get(`${API}/papers?q=Dense`)).json()
  const pdf = await (await reader.get(`${API}/papers/${items[0].id}/file`)).body()
  await reader.dispose()

  await page.goto('/')
  await page.getByRole('link', { name: 'Create an account' }).first().click()
  await page.getByLabel('Name').fill('Grace')
  await page.getByLabel('Email').fill(`grace-${Date.now()}@example.org`)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL('/welcome')
  await page.getByRole('button', { name: /^Skip/ }).click()
  await expect(page).toHaveURL('/app')

  await page.goto('/library')
  await page.locator('input[type=file]').first().setInputFiles({ name: 'dense.pdf', mimeType: 'application/pdf', buffer: pdf })
  await page.getByRole('link', { name: /Dense Retrieval with Learned Vectors/ }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dense Retrieval with Learned Vectors' })).toBeVisible()

  await page.goto('/library/search')
  await page.getByLabel('What to look for').fill('dense retrieval learned vectors')
  await page.getByRole('button', { name: 'Search', exact: true }).last().click()
  await page.locator('[data-passage]').first().getByRole('link', { name: /in the Reader/ }).click()
  await expect(page).toHaveURL(/\/reader\/.+page=1/)
  await expect(page.locator('canvas').first()).toBeVisible() // the PDF itself is drawn

  await page.getByRole('button', { name: /^Ask/ }).click()
  await page.getByLabel('Ask about this paper').fill('Does dense retrieval compare learned vectors of passages?')
  await page.keyboard.press('Enter')
  await expect(page.getByText('The paper evaluates its method on English text only')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Source 1/ })).toBeVisible()
  await expect(page.getByText('You have 19 of 20 left today')).toBeVisible()
})

test('an invite link fills in the code, and a wrong code is explained', async ({ page }) => {
  await page.route('**/api/v1/auth/signup', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { invite_required: true }, headers: { 'Access-Control-Allow-Origin': 'http://localhost:5174', 'Access-Control-Allow-Credentials': 'true' } })
      : route.fulfill({ status: 403, json: { detail: "That invite code isn't right.", code: 'invalid_invite' }, headers: { 'Access-Control-Allow-Origin': 'http://localhost:5174', 'Access-Control-Allow-Credentials': 'true' } }),
  )
  // The landing page comes first, and the code survives looking around before signing up.
  await page.goto('/?invite=blue-heron-lamp-42')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto('/signin')
  await page.getByRole('link', { name: 'Create an account' }).click()
  const code = page.getByLabel('Invite code')
  await expect(code).toHaveValue('blue-heron-lamp-42')
  await page.getByLabel('Name').fill('Grace')
  await page.getByLabel('Email').fill('grace@example.org')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText("That invite code isn't right.")).toBeVisible()
  await expect(code).toBeFocused()
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
})

test('the code from an invite link shows while the API is still starting', async ({ page }) => {
  await page.route('**/api/**', () => {}) // never answers
  await page.goto('/?invite=blue-heron-lamp-42')
  await page.getByRole('link', { name: 'Create an account' }).first().click()
  await expect(page.getByLabel('Invite code')).toHaveValue('blue-heron-lamp-42')
})

test('a slow start is explained instead of looking broken', async ({ page }) => {
  await page.route('**/api/v1/auth/me', () => {}) // never answers, like a host waking up
  await page.goto('/app')
  await expect(page.getByText('Axiom is starting.')).toBeVisible()
})

// The AGPL's promise to everyone who uses Axiom over a network.
test('the source code is one click away, signed out and signed in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'AGPL-3.0 licence' })).toHaveAttribute('href', /github\.com\/.+\/LICENSE$/)
  await page.context().addCookies(JSON.parse(await readFile(sessionOf('reader'), 'utf8')).cookies)
  await page.goto('/app')
  await page.getByRole('button', { name: /reader@example.org/ }).click()
  await expect(page.getByRole('menuitem', { name: /^Source code/ })).toHaveAttribute('href', /^https:\/\/github\.com\//)
})

test('a visitor can use the Visual Lab, even while the API sleeps, and nothing else', async ({ page }) => {
  await page.route('**/api/**', () => {}) // never answers
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Visual Lab' }).click()
  await expect(page).toHaveURL('/visual-lab')
  await page.getByRole('link', { name: /Self-attention/i }).first().click()
  await expect(page.getByRole('link', { name: 'All visualizations' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin?next=%2Fvisual-lab%2Fself-attention')
  await expect(page.getByRole('link', { name: 'Research Library' })).toHaveCount(0)
  await page.unroute('**/api/**')
  await page.goto('/library')
  await expect(page).toHaveURL('/signin?next=%2Flibrary')
})

test('someone signed in gets the Visual Lab inside the app', async ({ page }) => {
  await page.context().addCookies(JSON.parse(await readFile(sessionOf('reader'), 'utf8')).cookies)
  await page.goto('/visual-lab')
  await expect(page.getByRole('link', { name: 'Research Library' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create account' })).toHaveCount(0)
})

test('signed out, a page asks to sign in and then opens', async ({ page }) => {
  await page.goto('/gaps')
  await expect(page).toHaveURL('/signin?next=%2Fgaps')
  await page.getByLabel('Email').fill(emailOf('writer'))
  await page.getByLabel('Password', { exact: true }).fill('not the password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/gaps')

  await page.getByRole('button', { name: /writer@example.org/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/gaps')
  await expect(page).toHaveURL('/signin?next=%2Fgaps')
})

test.describe('with records', () => {
  test.use({ storageState: sessionOf('writer') })

  test('a gap becomes an experiment, without a hypothesis written for you', async ({ page }) => {
    await page.goto(`/gaps/${await firstId(page, '/gap-analyses')}`)
    await page.getByRole('link', { name: 'Plan an experiment' }).click()
    await expect(page.getByLabel('Name')).toHaveValue('Only English is evaluated')
    await expect(page.getByLabel('Hypothesis')).toHaveValue('')
    await page.getByRole('button', { name: /^Create/ }).click()
    await expect(page).toHaveURL(/\/experiment-lab\/[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Only English is evaluated' })).toBeVisible()
  })

  test('a discovered paper is saved to the Library', async ({ page }) => {
    await page.goto('/discovery?q=attention')
    await page.getByRole('button', { name: /^Save/ }).first().click()
    await expect.poll(async () => (await get<{ total: number }>(page, '/papers?q=Invented')).total).toBe(1)
    await page.goto('/library')
    await expect(page.getByRole('link', { name: /^Invented/ })).toBeVisible()
  })
})

test.describe('at the AI limit', () => {
  test.use({ storageState: sessionOf('limited') })

  test('a question is refused with the reason, and the paper stays readable', async ({ page }) => {
    await page.goto(`/reader/${await firstId(page, '/papers')}`)
    await page.getByRole('button', { name: /^Ask/ }).click()
    await page.getByLabel('Ask about this paper').fill('How does sparse retrieval use an inverted index?')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toContainText("You've used today's 20 AI requests")
    await expect(page.locator('canvas').first()).toBeVisible()
  })

  test("another person's records are not found", async ({ page, playwright }) => {
    const reader = await playwright.request.newContext({ storageState: sessionOf('reader') })
    const { items } = await (await reader.get(`${API}/papers`)).json()
    await reader.dispose()
    await page.goto(`/library/${items[0].id}`)
    await expect(page.locator('#main').getByText(/not found/i)).toBeVisible()
  })
})

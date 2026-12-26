import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { firstId, get, sessionOf } from './accounts.ts'

/**
 * Every page, in both themes, against axe-core's WCAG 2.2 AA rules, and at 320 px (what a
 * 1280 px window becomes at 400% zoom), where nothing may need sideways scrolling.
 *
 * axe finds what can be decided from the page itself: contrast, names, roles, structure. It
 * can't tell whether a name makes sense or whether the keyboard works (keyboard.spec.ts).
 */
type Route = [name: string, path: string | ((page: Page) => Promise<string>)]

const byId = (list: string, path: (id: string) => string) => async (page: Page) => path(await firstId(page, list))

const VISUAL_LAB: Route[] = [
  ['visual lab', '/visual-lab'],
  ...['gradient-descent', 'forward-pass', 'self-attention', 'transformer', 'rag-pipeline'].map((id): Route => [`visual lab: ${id}`, `/visual-lab/${id}`]),
]

const PUBLIC: Route[] = [
  ['landing', '/'],
  ['sign in', '/signin'],
  ['sign up', '/signup'],
  ...VISUAL_LAB,
]

/** Pages that differ when there is nothing in them. */
const INDEXES: Route[] = [
  ['dashboard', '/app'],
  ['discovery', '/discovery'],
  ['library', '/library'],
  ['library search', '/library/search'],
  ['reader index', '/reader'],
  ['intelligence', '/intelligence'],
  ['graph', '/graph'],
  ['gaps', '/gaps'],
  ['experiments', '/experiment-lab'],
  ['workflows', '/agents'],
  ['workspaces', '/workspace'],
]

const RECORDS: Route[] = [
  ['discovery results', '/discovery?q=attention'],
  ['search results', '/library/search?q=sparse retrieval inverted index'],
  ['reader', byId('/papers', (id) => `/reader/${id}`)],
  ['paper record', byId('/papers', (id) => `/library/${id}`)],
  ['analysis', async (page) => `/intelligence/${(await get<{ items: { paper_id: string }[] }>(page, '/analyses')).items[0].paper_id}`],
  ['comparison', byId('/comparisons', (id) => `/intelligence/compare/${id}`)],
  ['gap analysis', byId('/gap-analyses', (id) => `/gaps/${id}`)],
  ['workflow', byId('/research-workflows', (id) => `/agents/${id}`)],
  ['workspace', byId('/workspaces', (id) => `/workspace/${id}`)],
  ['experiment', byId('/experiments', (id) => `/experiment-lab/${id}`)],
  ['experiment comparison', byId('/experiments', (id) => `/experiment-lab/${id}?view=compare`)],
  ['experiment template', byId('/experiments', (id) => `/experiment-lab/${id}?view=run-template`)],
  ['new experiment', '/experiment-lab?new=1'],
  ['profile', '/profile'],
  ...VISUAL_LAB,
  ['not found', '/no-such-page'],
]

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.skeleton')).toHaveCount(0)
}

/** Each broken rule with the elements that break it, short enough to read in a terminal. */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze()
  return found.flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')} ${node.any[0]?.message ?? rule.help}`))
}

function checks(account: string, routes: Route[]): void {
  for (const [name, path] of routes) {
    for (const theme of ['dark', 'light']) {
      test(`${account}: ${name}, ${theme}`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('axiom-theme', t), theme)
        await open(page, typeof path === 'string' ? path : await path(page))
        expect.soft(await violations(page)).toEqual([])
        await page.setViewportSize({ width: 320, height: 640 })
        expect.soft(await violations(page), 'at 320 px').toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth), 'width at 320 px').toBeLessThanOrEqual(320)
      })
    }
  }
}

test.describe('signed out', () => checks('visitor', PUBLIC))
test.describe('with records', () => {
  test.use({ storageState: sessionOf('reader') })
  checks('reader', [...INDEXES, ...RECORDS])
})
test.describe('without records', () => {
  test.use({ storageState: sessionOf('empty') })
  checks('empty', INDEXES)
})

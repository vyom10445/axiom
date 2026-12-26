import { expect, type Page, test } from '@playwright/test'
import { firstId, sessionOf } from './accounts.ts'

// Everything here uses only keys, as someone who can't use a mouse would.
test.use({ storageState: sessionOf('reader') })

const main = (page: Page) => page.locator('#main')

test('the first Tab stop skips the navigation', async ({ page }) => {
  await page.goto('/library')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(main(page)).toBeFocused()
})

test('following a link moves the keyboard to the new page and announces it', async ({ page }) => {
  await page.goto('/app')
  await page.getByRole('navigation').getByRole('link', { name: 'Research Library' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Research Library' })).toBeVisible()
  await expect(main(page)).toBeFocused()
  await expect(page.locator('[data-page-announcer]')).toHaveText('Research Library')
})

test('a page chosen from the account menu gets the keyboard too', async ({ page }) => {
  await page.goto('/app')
  await page.getByRole('button', { name: /reader@example.org/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Profile' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/profile')
  await expect(main(page)).toBeFocused()
})

test('the command palette opens, finds a paper and gives the focus back', async ({ page }) => {
  await page.goto('/app')
  const opener = page.getByRole('button', { name: /^Search/ }).first()
  await opener.focus()
  await page.keyboard.press('Control+K')
  const box = page.getByRole('combobox')
  await expect(box).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()

  await page.keyboard.press('Control+K')
  await page.keyboard.type('Dense Retr')
  const paper = page.getByRole('option', { name: /Dense Retrieval with Learned Vectors/ })
  await expect(paper).toBeVisible()
  while ((await paper.getAttribute('aria-selected')) !== 'true') await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/library\/[0-9a-f-]{36}$/)
  await expect(main(page)).toBeFocused()
})

test('the sidebar scrolls on a short window instead of squashing its search box', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.goto('/app')
  expect((await page.getByRole('button', { name: /^Search/ }).first().boundingBox())?.height).toBe(32)
})

test('the research map is one Tab stop, moved through with the arrows', async ({ page }) => {
  await page.goto('/app')
  const map = page.getByRole('group', { name: /^Research map/ })
  await expect(map.locator('button[tabindex="0"]')).toHaveCount(1)
  await map.getByRole('button', { name: 'Research Discovery' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(map.getByRole('button', { name: 'Intelligent Reader' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(map.getByRole('button', { name: 'Intelligent Reader' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/reader')
})

test('a dialog keeps the focus and returns it', async ({ page }) => {
  await page.goto(`/workspace/${await firstId(page, '/workspaces')}`)
  const opener = page.getByRole('button', { name: /^Delete/ })
  await opener.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    await expect(dialog.locator(':focus')).toHaveCount(1)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('the small-screen menu opens, closes with Escape and returns to its button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/app')
  await page.getByRole('button', { name: 'Open navigation' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'Research Library' }).first()).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused()
  await expect(page.locator('#app-sidebar')).toBeHidden()
})

/** Tab from the top until the focus leaves the page. Every stop must show where it is. */
for (const path of ['/app', '/library', '/discovery', '/intelligence', '/gaps', '/graph', '/experiment-lab', '/agents', '/workspace', '/visual-lab/self-attention', '/profile']) {
  test(`every Tab stop on ${path} is visible, and none is a trap`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached()
    await page.waitForLoadState('networkidle')
    const problems: string[] = []
    let stops = 0
    for (; stops < 150; stops++) {
      await page.keyboard.press('Tab')
      const stop = await page.evaluate(() => {
        const e = document.activeElement
        if (!e || e === document.body) return null
        // The mark can be on the element, on the label of a hidden radio or checkbox, or around
        // a form that is one field.
        const marked = [e, e.closest('label'), e.closest('form'), ...e.children].some((x) => {
          if (!x) return false
          const style = getComputedStyle(x)
          return (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || (x instanceof SVGElement && style.stroke === getComputedStyle(document.documentElement).getPropertyValue('--ring'))
        })
        const { width, height } = (e.closest('label') ?? e).getBoundingClientRect()
        return { marked, sized: width > 0 && height > 0, html: e.outerHTML.slice(0, 160) }
      })
      if (!stop) break
      if (!stop.marked || !stop.sized) problems.push(stop.html)
    }
    expect(problems).toEqual([])
    expect(stops, 'the focus should leave the page').toBeLessThan(150)
    expect(stops).toBeGreaterThan(10)
  })
}

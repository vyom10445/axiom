import { expect, test } from '@playwright/test'
import { ACCOUNTS, emailOf, PASSWORD, sessionOf } from './accounts.ts'

// Signs in once per account, through the real form, and keeps the cookie for the other tests.
for (const account of ACCOUNTS) {
  test(`sign in as ${account}`, async ({ page }) => {
    await page.goto('/signin')
    await page.getByLabel('Email').fill(emailOf(account))
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL('/app')
    await page.context().storageState({ path: sessionOf(account) })
  })
}

import { expect, type Locator, type Page } from '@playwright/test'

/** Signs in through the real login page and waits for the role's home page. */
export async function signIn(page: Page, account: { email: string; password: string }, home: RegExp): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(home, { timeout: 30_000 })
}

/** The signed-in user's Supabase access token, read from the session the app stores. */
export async function accessToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (!key || !/^sb-.+-auth-token$/.test(key)) continue
      try { return (JSON.parse(localStorage.getItem(key) ?? '') as { access_token?: string }).access_token ?? null } catch { return null }
    }
    return null
  })
  if (!token) throw new Error('No Supabase session was found in the browser.')
  return token
}

/** Chooses the first option whose text contains `text`; option labels hold IDs and terms we don't know up front. */
export async function selectOptionContaining(select: Locator, text: string): Promise<void> {
  const option = select.locator('option').filter({ hasText: text }).first()
  await expect(option, `an option containing "${text}"`).toBeAttached({ timeout: 30_000 })
  await select.selectOption(await option.getAttribute('value') ?? '')
}

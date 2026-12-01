import { employee, expect, test } from '../test-support/authFixture.js'
import AxeBuilder from '@axe-core/playwright'

test('profile and password share the home layout in both themes and the confirmation is accessible', async ({
  page,
}) => {
  await page.goto('/')
  const shell = page.locator('.workspace')
  const heading = page.locator('.page-heading')
  async function horizontalBounds(locator) {
    const { x, width } = await locator.boundingBox()
    return { x, width }
  }

  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') {
      await page.getByRole('link', { name: 'Iestatījumi' }).click()
      await page
        .getByRole('group', { name: 'Vizuālais režīms' })
        .getByRole('button', { name: 'Tumšs' })
        .click()
      await page.getByRole('button', { name: 'Atpakaļ' }).click()
    }
    await expect(page.locator('.v-application')).toHaveClass(new RegExp(`v-theme--${theme}`))
    await expect(page.getByRole('heading', { name: 'Sākums', exact: true })).toBeVisible()
    const homeShell = await horizontalBounds(shell)
    const homeContent = await horizontalBounds(heading)
    await page.getByRole('link', { name: 'Profils' }).click()
    const signOut = page.getByRole('button', { name: 'Izrakstīties' })
    await expect(signOut).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await horizontalBounds(shell)).toEqual(homeShell)
    for (const card of [
      page.getByText('GASO darba konts').locator('../..'),
      page.getByRole('link', { name: /Mainīt paroli/ }),
    ]) {
      expect(await horizontalBounds(card)).toEqual(homeContent)
    }
    await signOut.click()
    const dialog = page.getByRole('dialog', { name: 'Vai vēlaties izrakstīties?' })
    await expect(dialog).toBeVisible()
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    expect(result.violations.map(({ id }) => id)).toEqual([])
    await dialog.getByRole('button', { name: 'Atcelt' }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('link', { name: /Mainīt paroli/ }).click()
    const submit = page.getByRole('button', { name: 'Saglabāt jauno paroli' })
    await expect(submit).toBeVisible()
    expect(await horizontalBounds(shell)).toEqual(homeShell)
    expect(await horizontalBounds(submit)).toEqual(homeContent)
    await page.getByRole('button', { name: 'Atpakaļ' }).click()
    await page.getByRole('link', { name: 'Sākums', exact: true }).click()
  }
})

test('profile uses the confirmed account and waits for logout confirmation', async ({ page }) => {
  const requests = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push(url.pathname)
  })
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/')
  await page.getByRole('link', { name: 'Profils' }).click()
  await expect(page.getByRole('heading', { name: 'Anna Testiņa' })).toBeVisible()
  await expect(page.getByText(employee.email)).toBeVisible()
  await expect(page.getByText('GASO darba konts')).toBeVisible()
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  expect(requests).toEqual(['/api/auth/me'])

  const signOut = page.getByRole('button', { name: 'Izrakstīties' })
  const dialog = page.getByRole('dialog', { name: 'Vai vēlaties izrakstīties?' })
  await signOut.click()
  await expect(dialog.getByRole('button', { name: 'Atcelt' })).toBeFocused()
  await page.evaluate(() => window.dispatchEvent(new Event('gaso:back', { cancelable: true })))
  await expect(dialog).toBeHidden()
  await expect(signOut).toBeFocused()
  expect(requests).toEqual(['/api/auth/me'])
  await signOut.click()
  await dialog.getByRole('button', { name: 'Izrakstīties' }).click()
  await expect.poll(() => requests.filter((path) => path.endsWith('/logout')).length).toBe(1)
})

test('password has its own screen and validates fields before sending the change', async ({
  page,
}) => {
  let attempts = 0
  await page.route('**/api/auth/password', (route) => {
    attempts++
    if (attempts === 1)
      return route.fulfill({
        status: 422,
        json: {
          error: {
            code: 'current_password_invalid',
            fields: { current_password: 'current_password_invalid' },
          },
        },
      })
    expect(route.request().method()).toBe('PUT')
    return route.fulfill({ json: employee })
  })
  await page.goto('/#/profile/password')
  await page.getByRole('button', { name: 'Atpakaļ' }).click()
  await expect(page).toHaveURL(/#\/profile$/)
  await page.getByRole('link', { name: /Mainīt paroli/ }).click()
  await expect(page.getByText('No 12 līdz 1024 rakstzīmēm.', { exact: false })).toBeVisible()
  const current = page.getByLabel('Pašreizējā parole', { exact: true })
  const password = page.getByLabel('Jaunā parole', { exact: true })
  const confirmation = page.getByLabel('Atkārtot jauno paroli', { exact: true })
  const submit = page.getByRole('button', { name: 'Saglabāt jauno paroli' })
  await current.fill('wrong-current')
  await password.fill('🔐'.repeat(11))
  await confirmation.fill('wrong')
  await submit.click()
  await expect(password).toHaveAttribute('aria-invalid', 'true')
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true')
  expect(attempts).toBe(0)

  await password.fill('🔐'.repeat(12))
  await confirmation.fill('🔐'.repeat(12))
  await password.locator('..').getByRole('button', { name: 'Rādīt paroli' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await expect(current).toHaveAttribute('type', 'password')
  await submit.click()
  await expect(current).toHaveAttribute('aria-invalid', 'true')
  await expect(current).toBeFocused()
  await current.fill('valid-current')
  await submit.click()
  await expect(page).toHaveURL(/#\/profile$/)
  await expect(page.getByRole('status')).toContainText('Parole veiksmīgi mainīta.')
  expect(attempts).toBe(2)
})

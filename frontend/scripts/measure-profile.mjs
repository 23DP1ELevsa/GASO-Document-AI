import { chromium } from 'playwright'

const urls = process.argv.slice(2)
if (!urls.length)
  throw new Error('Usage: node scripts/measure-profile.mjs <Vite URL> [preview URL]')
const user = {
  id: '000000000000000000000001',
  firstName: 'Anna',
  lastName: 'Testiņa',
  email: 'anna.testina@gaso.lv',
}
const endpoint = process.env.GASO_PROFILE_CDP
const browser = endpoint
  ? await chromium.connectOverCDP(endpoint)
  : await chromium.launch({ channel: 'chrome' })
const webView = endpoint ? browser.contexts()[0]?.pages()[0] : undefined
const originalUrl = webView && webView.url()
const mockApi = async (route) => {
  const path = new URL(route.request().url()).pathname
  await new Promise((resolve) => setTimeout(resolve, 120))
  if (path.endsWith('/csrf-cookie')) return route.fulfill({ status: 204 })
  if (path.endsWith('/login')) return route.fulfill({ json: user })
  return route.fulfill({ status: 401, json: { error: { code: 'unauthenticated' } } })
}
let cdp
const results = []
try {
  if (endpoint) {
    if (!webView || !/^https?:\/\/(localhost|127\.0\.0\.1):5173\/(#\/(login)?)?$/.test(originalUrl))
      throw new Error('Open the app login or home screen before measuring the test origins')
    if (urls.some((url) => new URL(url).origin === new URL(originalUrl).origin))
      throw new Error('Use dedicated test origins for the WebView benchmark')
    cdp = await webView.context().newCDPSession(webView)
    await cdp.send('Network.setBypassServiceWorker', { bypass: true })
  }
  for (const url of urls) {
    const apiPattern = `${new URL(url).origin}/api/**`
    const runs = []
    for (let i = 0; i < 5; i++) {
      const context = webView?.context() || (await browser.newContext({ serviceWorkers: 'block' }))
      const page = webView || (await context.newPage())
      await page.route(apiPattern, mockApi)
      await page.goto(new URL(`/?profile-measure=${i}#/login`, url).href, { waitUntil: 'commit' })
      const cold = await page.evaluate(() => {
        return new Promise((resolve) => {
          const observer = new MutationObserver(check)
          function check() {
            if (!document.querySelector('form input[name="email"]')) return
            observer.disconnect()
            requestAnimationFrame(() => resolve(performance.now()))
          }
          observer.observe(document, { childList: true, subtree: true })
          check()
        })
      })
      await page.getByLabel('Darba e-pasts').fill(user.email)
      await page.getByLabel('Parole', { exact: true }).fill('mērījumu-parole')
      async function measure(action, selector, title) {
        return page.evaluate(
          ({ action, selector, title }) => {
            const start = performance.now()
            return new Promise((resolve) => {
              const observer = new MutationObserver(() => {
                if (document.querySelector('main h1')?.textContent.trim() !== title) return
                observer.disconnect()
                requestAnimationFrame(() => {
                  const end = performance.now()
                  const entries = performance
                    .getEntriesByType('resource')
                    .filter((entry) => entry.startTime >= start)
                  const api = entries.filter((entry) =>
                    new URL(entry.name).pathname.startsWith('/api/'),
                  )
                  const modules = entries.filter(
                    (entry) =>
                      !api.includes(entry) &&
                      /\.(?:m?js|vue)(?:\?|$)|\/node_modules\//.test(entry.name),
                  )
                  resolve({
                    ms: end - start,
                    modules: modules.length,
                    moduleFiles: modules.map((entry) => new URL(entry.name).pathname),
                    moduleWindowMs: modules.length
                      ? Math.max(...modules.map((entry) => entry.responseEnd)) -
                        Math.min(...modules.map((entry) => entry.startTime))
                      : 0,
                    apiMs: Object.fromEntries(
                      api.map((entry) => [
                        new URL(entry.name).pathname,
                        Math.round(entry.duration),
                      ]),
                    ),
                  })
                })
              })
              observer.observe(document.querySelector('main'), { childList: true, subtree: true })
              const target = document.querySelector(selector)
              if (action === 'submit') target.requestSubmit()
              else target.click()
            })
          },
          { action, selector, title },
        )
      }
      const login = await measure('submit', 'main form', 'Sākums')
      const firstProfile = await measure('click', 'nav a[href="#/profile"]', 'Mans profils')
      await measure('click', 'nav a[href="#/"]', 'Sākums')
      const repeatProfile = await measure('click', 'nav a[href="#/profile"]', 'Mans profils')
      const session = await page.evaluate(
        () =>
          performance
            .getEntriesByType('resource')
            .find((entry) => entry.name.endsWith('/api/auth/me'))?.duration,
      )
      runs.push({ cold, session, login, firstProfile, repeatProfile })
      if (webView) await page.unroute(apiPattern, mockApi)
      else await context.close()
    }
    results.push({ url, runs })
  }
  console.log(JSON.stringify(results, null, 2))
} finally {
  if (cdp) {
    for (const url of urls) await webView.unroute(`${new URL(url).origin}/api/**`, mockApi)
    await cdp.send('Network.setBypassServiceWorker', { bypass: false })
    await webView.goto(originalUrl, { waitUntil: 'commit' })
    await cdp.detach()
  }
  await browser.close()
}

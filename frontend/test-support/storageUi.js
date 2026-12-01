export const cloudMode = (page) => page.getByRole('button', { name: /^Sinhronizēt dokumentus/ })
export const deviceMode = (page) => page.getByRole('button', { name: /^Tikai šajā ierīcē/ })

export async function showCopies(page) {
  const summary = page.getByText('Dokumentu kopijas un atjaunošana', { exact: true })
  if (!(await summary.evaluate((element) => element.parentElement.open))) await summary.click()
}

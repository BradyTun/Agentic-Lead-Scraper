import { expect, test } from '@playwright/test'

test('operator approves an ICP, runs research, and accepts an evidence-backed lead', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle("Brady's Scraper")
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
  await page.getByRole('button', { name: 'Simple mode' }).click()
  await page.getByRole('button', { name: /Yangon museums/ }).click()
  await expect(page.getByRole('button', { name: 'Approve ICP' })).toBeVisible()
  await page.getByRole('button', { name: 'Approve ICP' }).click()
  await expect(page.getByRole('link', { name: 'Create campaign' })).toBeVisible()
  await page.getByRole('link', { name: 'Create campaign' }).click()
  await page.getByLabel('Campaign name').fill(`Yangon museum browser test ${Date.now()}`)
  await expect(page.getByLabel('Target location')).toHaveValue('Yangon')
  await expect(page.getByLabel('Research budget (USD)')).toHaveValue('1')
  await page.getByLabel('Target qualified leads').fill('1')
  await page.getByLabel('Maximum iterations').fill('8')
  await expect(page.getByLabel('Research model')).toBeEnabled()
  await page.getByLabel('Research model').selectOption('none')
  await expect(page.getByLabel('Maximum duration')).toHaveValue('5')
  await page.getByLabel('Duration unit').selectOption('seconds')
  await expect(page.getByLabel('Maximum duration')).toHaveValue('300')
  await page.getByLabel('Duration unit').selectOption('minutes')
  await page.getByLabel('Maximum duration').fill('2')
  await page.getByRole('button', { name: 'Launch campaign' }).click()
  await expect(page.getByRole('heading', { name: 'Research timeline' })).toBeVisible()
  const runId = new URL(page.url()).hash.split('/')[1]
  const run = await (await page.request.get(`/api/campaigns/${runId}`)).json()
  expect(run.duration_seconds).toBe(120)
  expect(run.model).toBe('none')
  const available = page.getByText('Awaiting Review', { exact: true }).first()
  const failed = page.getByText('Failed', { exact: true }).first()
  await expect(available.or(failed).first()).toBeVisible({ timeout: 30_000 })
  if (await failed.isVisible()) {
    await expect(page.getByText('Selected sources unavailable', { exact: true }).first()).toBeVisible()
    return
  }
  await page.getByRole('link', { name: 'Review leads' }).click()
  await expect(page.getByRole('heading', { name: 'Ranked results' })).toBeVisible()
  const noLeads = page.getByText('No leads to review', { exact: true })
  const exportLink = page.getByRole('link', { name: 'Export to Excel' })
  await expect(noLeads.or(exportLink)).toBeVisible()
  if (await noLeads.isVisible()) return
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportLink.click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
  await page.getByRole('table').locator('tbody tr').first().getByRole('button', { name: /^View / }).click()
  await expect(page.getByRole('heading', { name: 'Observed evidence' })).toBeVisible()
  await page.getByLabel('Review note').fill('Confirmed geographic fit.')
  await page.getByRole('button', { name: 'Accept lead' }).click()
  await expect(page.getByText('accepted', { exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Close lead details' }).click()
  await expect(page.getByText('Operator accepted')).toBeVisible()
  await page.getByRole('button', { name: 'Complete review' }).click()
  await expect(page.getByText('Completed', { exact: true })).toBeVisible()
})

test('mobile campaign supports both platform selections without a company name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sample = await (await page.request.post('/api/examples/pos')).json()
  const sources = await (await page.request.get('/api/sources')).json()
  await page.request.post(`/api/icps/${sample.icp.id}/approve`)
  await page.goto('/#draft')
  await page.getByLabel('Campaign name').fill(`Yangon browser test ${Date.now()}`)
  await page.getByLabel('Approved ICP').selectOption(sample.icp.id)
  await page.getByLabel('Target location').fill('Yangon, Myanmar')
  for (const name of ['Public business directory', 'OpenStreetMap', 'GLEIF']) {
    await page.getByRole('checkbox', { name, exact: true }).uncheck()
  }
  await expect(page.getByRole('checkbox', { name: 'Google Maps', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'LinkedIn', exact: true })).toBeChecked()
  await page.getByLabel('Research model').selectOption('none')
  await page.getByRole('button', { name: 'Launch campaign' }).click()
  if (sources.map_research_available) {
    await expect(page.getByRole('heading', { name: 'Research timeline' })).toBeVisible()
    await page.getByRole('link', { name: 'Review leads' }).click()
    await expect(page.getByRole('heading', { name: 'Ranked results' })).toBeVisible()
    await expect(page.locator('.source-platform')).toHaveCount(0)
  } else {
    await expect(page.getByRole('heading', { name: 'Campaign results', exact: true })).toBeVisible()
    await expect(page.locator('.source-platforms img')).toHaveCount(2)
    await expect.poll(() => page.locator('.source-platforms img').evaluateAll(images =>
      images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    await expect(page.getByRole('link', { name: 'Open Google Maps' })).toHaveAttribute('href', /google\.com\/maps\/search\/.*Yangon/)
    await expect(page.getByRole('link', { name: 'Open LinkedIn' })).toHaveAttribute('href', /linkedin\.com\/search\/results\/companies\/.*Yangon/)
  }
  await page.getByRole('link', { name: 'Data sources', exact: true }).click()
  for (const name of ['LinkedIn', 'Google Maps']) {
    const card = page.locator('.source-panel').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await expect(card.getByText('Live data', { exact: true })).toBeVisible()
    await expect(card.getByRole('link', { name: 'Use in a campaign' })).toHaveAttribute('href', '#draft')
  }
  await expect(page.getByRole('heading', { name: 'Public business directory' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'OpenStreetMap', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'GLEIF', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Add a public website' })).toBeVisible()
  await expect(page.getByLabel('Listing link class (optional)')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

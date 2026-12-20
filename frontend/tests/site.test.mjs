import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.OPENLIMS_SITE_TEST_URL
const skip = !base && 'Set OPENLIMS_SITE_TEST_URL to the local static preview'
test(
  'the built homepage contains the project and setup guide before JavaScript runs',
  { skip },
  async () => {
    const html = await readFile(
      new URL('../site-dist/index.html', import.meta.url),
      'utf8',
    )
    for (const text of [
      'Sample tracking',
      'OpenRouter',
      'docker compose up --build',
      'https://app.openlims.dev',
    ]) {
      assert.ok(html.includes(text))
    }
  },
)

test(
  'landing page layouts, screen gallery and navigation',
  { skip },
  async (t) => {
    const browser = await chromium.launch({
      channel: process.env.OPENLIMS_BROWSER_CHANNEL,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    page.setDefaultTimeout(5000)
    const click = (name) =>
      page.getByRole('button', { name, exact: true }).click()
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const path of ['/', '/?view=journal', '/?view=tour']) {
        await page.goto(new URL(path, base).href)
        await page
          .getByRole('heading', { name: 'Sample tracking, end to end.' })
          .waitFor()
        const photo = page.locator('#tour .shot img')
        await photo.waitFor()
        const first = await photo.getAttribute('src')
        const images = new Set()
        for (let n = 0; n < 5; n++) {
          await photo.evaluate((img) => img.decode())
          images.add(await photo.getAttribute('src'))
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth),
            width,
          )
          await click('Next screen')
        }
        assert.equal(images.size, 5)
        assert.equal(await photo.getAttribute('src'), first)
        await photo.click()
        await click('Zoom in')
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        if (width === 390) await click('Toggle navigation')
        await page
          .getByRole('link', { name: 'Deployment', exact: true })
          .click()
        assert.equal(new URL(page.url()).hash, '#deploy')
        assert.equal(
          await page
            .getByRole('link', { name: 'Open app' })
            .first()
            .getAttribute('href'),
          'https://app.openlims.dev',
        )
      }
    }
    assert.deepEqual(errors, [])
  },
)

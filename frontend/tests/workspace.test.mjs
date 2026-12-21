import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'

const base = process.env.OPENLIMS_TEST_URL
const skip = !base && 'Set OPENLIMS_TEST_URL to the local demo workspace'

async function workspace(t, path, role) {
  const url = new URL(base)
  assert.ok(
    ['localhost', '127.0.0.1'].includes(url.hostname),
    'Use a disposable local demo stack',
  )
  const browser = await chromium.launch({
    channel: process.env.OPENLIMS_BROWSER_CHANNEL,
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  await page.goto(new URL(path, url).href)
  await page.getByLabel('Email').fill(role + '@openlims.example')
  await page.getByLabel('Password').fill('openlims-demo-only')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('navigation').waitFor()
  return page
}

test(
  'lab links retain queue and sorting through login, record reload and back',
  { skip },
  async (t) => {
    const page = await workspace(
      t,
      '/samples?status=in-progress&sort=accession',
      'lab-user',
    )
    const row = page.locator('tbody').getByRole('link').first()
    const id = await row.innerText()
    await row.click()
    await page.getByRole('dialog').waitFor()
    const url = new URL(page.url())
    assert.match(url.pathname, /^\/samples\/\d+$/)
    assert.equal(url.searchParams.get('status'), 'in-progress')
    assert.equal(url.searchParams.get('sort'), 'accession')
    await page.reload()
    await page
      .getByRole('dialog')
      .getByRole('heading', { name: id })
      .first()
      .waitFor()
    await page.goBack()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(new URL(page.url()).pathname, '/samples')
    await page.goto(new URL('/users', base).href)
    await page.getByText(/available to your role/).waitFor()
  },
)

test(
  'manager reports reopen, and workflow creation is restricted',
  { skip },
  async (t) => {
    const page = await workspace(t, '/overview?days=7&metric=1', 'manager')
    await page.reload()
    await page.getByRole('heading', { name: 'Lab performance' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('days'), '7')
    await page.getByRole('link', { name: 'View diagram' }).first().click()
    await page.getByText('Workflow diagram', { exact: true }).waitFor()
    await page.goto(new URL('/workflows/new', base).href)
    await page.getByText(/Only administrators can configure/).waitFor()
  },
)

test(
  'admin can preview a draft and cancel discarding it on sign-out',
  { skip },
  async (t) => {
    const page = await workspace(t, '/workflows/new', 'admin')
    const click = (name) =>
      page.getByRole('button', { name, exact: true }).click()
    await click('Edit JSON')
    await click('Use example JSON')
    await page.locator('.statechart-node').first().waitFor()
    const prompt = page.waitForEvent('dialog')
    page.once('dialog', (dialog) => dialog.dismiss())
    await click('Sign out')
    assert.equal((await prompt).type(), 'confirm')
    await page.getByRole('button', { name: 'Test workflow' }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/workflows/new')
  },
)

test('admin can open webhook subscriptions after sign-in', { skip }, async (t) => {
  const page = await workspace(t, '/integrations', 'admin')
  await page.getByRole('heading', { name: 'Integrations' }).waitFor()
  await page.getByRole('button', { name: 'Add endpoint' }).click()
  for (const event of ['sample.registered', 'workflow.published', 'batch.created']) {
    await page.getByRole('checkbox', { name: event, exact: true }).check()
  }
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
})

test('instrument run workspace supports inbound source registration', { skip }, async (t) => {
  const page = await workspace(t, '/integrations', 'admin')
  await page.getByRole('link', {name: 'Manage inbound sources and runs'}).click()
  await page.getByRole('heading', {name: 'Instrument runs'}).waitFor()
  await page.getByRole('button', {name: 'Sources', exact: true}).click()
  await page.getByRole('button', {name: 'Register source'}).waitFor()
  await page.getByRole('button', {name: 'Events', exact: true}).click()
  await page.getByText('No incoming events yet.').waitFor()
})

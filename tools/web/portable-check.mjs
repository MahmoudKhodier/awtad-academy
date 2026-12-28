// Accept only a byte-for-byte copy of the local, verified demo. Exercise it
// from a lone file in an offline, temporary browser profile with no host app.
import assert from 'node:assert/strict'
import { mkdtempDisposableSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect } from '@playwright/test'
import { openBrowser, root } from './harness.mjs'
import { portablePage } from './portable.mjs'

const path = process.argv[2] ? resolve(process.argv[2]) : join(root, 'artifacts/portable/Awtad-demo.html')
const file = readFileSync(path, 'utf8')
assert.ok(file === portablePage(), 'Expected this build’s portable demo')
const work = join(root, '.work')
mkdirSync(work, { recursive: true })
const folder = mkdtempDisposableSync(join(work, 'portable-'))
const demo = join(folder.path, 'أوتاد تجربة.html')
const url = pathToFileURL(demo).href
writeFileSync(demo, file)
const browser = await openBrowser()
try {
  const context = await browser.newContext({
    offline: true, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block',
    viewport: { width: 1366, height: 820 },
  })
  const errors = []
  context.on('request', request => {
    if (request.url().split('#')[0] !== url) errors.push('Unexpected resource ' + request.url().slice(0, 70))
  })
  async function open(title) {
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', e => errors.push(e.message.slice(0, 250)))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 250)) })
    await page.clock.setFixedTime(new Date('2026-12-12T14:05:00Z'))
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('demo-roles')).toBeVisible({ timeout: 18000 })
    await expect(page).toHaveURL(url + '#login')
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    await page.getByRole('button', { name: /^الطالب ووليّ الأمر / }).click()
    await expect(page.getByText(title, { exact: true })).toBeVisible()
    return page
  }
  const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
  const first = await open('ورد اليوم')
  await click(first, 'افتح المصحف')
  await expect(first.getByTestId('learn-ayah-67:1')).toBeVisible()
  await click(first, 'التفسير')
  await expect(first.getByTestId('learn-tafsir')).toContainText('الذي بيده مُلك الدنيا والآخرة وسلطانهما')
  await click(first, 'إغلاق')
  const fonts = await first.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts, f => f.status === 'loaded' ? f.family : '').sort()
  })
  assert.deepEqual(fonts, ['Awtad','AwtadBold','AwtadMedium','AwtadQuran'])
  await click(first.getByRole('navigation'), 'اليوم')
  await click(first, 'الخطة كاملة')
  await first.getByRole('button', { name: /^تسجيل الإنجاز · .*حفظ · سورة الملك · من الآية 1 إلى 5$/ }).first().click()
  await expect(first.getByText('أنجزت 3 من 7', { exact: true })).toBeVisible()
  await first.close()
  const reopened = await open('ورد الحفظ والمراجعة')
  await click(reopened, 'الخطة كاملة')
  await expect(reopened.getByText('أنجزت 3 من 7', { exact: true })).toBeVisible()
  await expect(reopened.getByRole('button', { name: /^تراجع عن الإتمام · .*حفظ · سورة الملك · من الآية 1 إلى 5$/ }).first()).toBeVisible()
  await context.close()
  assert.deepEqual(errors, [])
  console.log('Verified isolated desktop file, offline Arabic reader, tafsir, fonts and plan progress after reopening')
} finally {
  await browser.close()
  folder.remove()
}

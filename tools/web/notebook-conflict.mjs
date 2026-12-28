// Two real pages share one disposable origin. The harness serves only the disk export.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { inspect, openBrowser, pageFor, root, settle } = await import('./harness.mjs')
const { expect } = await import('@playwright/test')
const dist = resolve(root, process.argv[2] || 'dist')
const index = resolve(dist, 'index.html')
const html = readFileSync(index, 'utf8')
assert.match(html, /_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js\?v=[a-f0-9]{20}/)

async function exercise(browser, lang, locks) {
  const t = (ar, en) => lang === 'ar' ? ar : en
  const settings = { role: 'parent', lang, width: 390, height: 844, dist, time: '2026-12-12T07:00:00Z' }
  let context
  const shared = {
    async newPage(options) {
      context ??= await browser.newContext(options)
      const page = await context.newPage()
      if (!locks) await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
      return page
    },
  }
  const tabs = []
  async function open() {
    const result = await pageFor(shared, settings)
    tabs.push(result)
    const { page } = result
    assert.equal(await page.evaluate(() => !!navigator.locks), locks)
    const main = page.getByRole('main')
    const button = name => main.getByRole('button', { name, exact: typeof name === 'string' })
    const click = name => button(name).click()
    await click(t('افتح المصحف', 'Read Quran'))
    await expect(button(t('ضع علامة', 'Bookmark'))).toBeVisible()
    const read = suffix => page.evaluate(suffix => {
      const key = Object.keys(localStorage).find(k => k.startsWith('@awtad/study/v1/') && k.endsWith(suffix))
      return key ? JSON.parse(localStorage.getItem(key)) : null
    }, suffix)
    const note = main.getByRole('textbox', { name: t('ملاحظاتي على الآية', 'My notes on this ayah') })
    return { page, main, button, click, read, note }
  }
  try {
    const a = await open(), b = await open()
    assert.equal(await a.read('/notebook'), null, 'Opening either reader must not save')
    await a.click(t('ضع علامة', 'Bookmark'))
    await expect.poll(async () => (await b.read('/notebook'))?.bookmarks).toEqual(['67:1'])
    const saved = await a.read('/notebook')
    await b.click(t('تغيير الورد', 'Change passage'))
    const picker = b.page.getByRole('dialog')
    await picker.getByRole('textbox', { name: t('سورة أو آية', 'Surah or ayah') }).fill('112:2')
    await picker.getByRole('button', { name: /ٱللَّهُ ٱلصَّمَدُ/ }).click()
    const reopen = t('فتح الدفتر المحفوظ', 'Open saved notebook')
    await expect(b.button(reopen)).toBeVisible()
    await expect(b.main).toContainText(t('تعديلاتك هنا غير محفوظة', 'Your edits here are unsaved'))
    await expect(b.main).toContainText(t('الإخلاص · الآية ٢', 'Al-Ikhlaas · Ayah 2'))
    await b.click(t('ضع علامة', 'Bookmark'))
    await settle(b.page)
    assert.deepEqual(await a.read('/notebook'), saved)
    assert.deepEqual((await inspect(b.page)).overflow, [])
    await b.click(reopen)
    await expect(b.button(t('إزالة العلامة', 'Unmark'))).toBeVisible()
    await expect(b.button(reopen)).toHaveCount(0)
    assert.deepEqual(await a.read('/notebook'), saved)

    // The stale board must not register itself in the notebook either.
    for (const tab of [a, b]) {
      await tab.click(/^(السبورة|السبورة الذكية|Board|Whiteboard)$/)
      await expect(tab.note).toHaveValue('')
    }
    if (locks) {
      // Hold the document lock until both tabs have requested it. Both read an
      // empty board, so checking outside the lock would let both writes win.
      const key = await a.page.evaluate(() => Object.keys(localStorage).find(k =>
        k.startsWith('@awtad/study/v1/') && k.endsWith('/notebook')).replace(/notebook$/, 'board/67:1'))
      await a.page.evaluate(key => new Promise(ready => {
        navigator.locks.request(key, () => new Promise(release => {
          window.releaseBoard = release
          ready()
        }))
      }), key)
      const queued = () => a.page.evaluate(async key =>
        (await navigator.locks.query()).pending.filter(lock => lock.name === key).length, key)
      await a.note.fill('saved in first tab')
      await expect.poll(queued).toBe(1)
      await b.note.fill('second tab draft')
      await expect.poll(queued).toBe(2)
      assert.equal(await a.read('/board/67:1'), null)
      await a.page.evaluate(() => window.releaseBoard())
    } else {
      await a.note.fill('saved in first tab')
      await expect.poll(async () => (await b.read('/board/67:1'))?.note).toBe('saved in first tab')
      await b.note.fill('second tab draft')
    }
    await expect.poll(async () => (await b.read('/notebook'))?.boards).toEqual(['67:1'])
    const restoreBoard = t('فتح السبورة المحفوظة', 'Open saved board')
    await expect(b.button(restoreBoard)).toBeVisible()
    await expect(b.button(reopen)).toHaveCount(0)
    await expect(b.note).toHaveValue('second tab draft')
    assert.equal((await a.read('/board/67:1')).note, 'saved in first tab')
    await b.click(/^(المصحف|مصحف الطالب|Reader|Quran reader)$/)
    await b.click(/^(السبورة|السبورة الذكية|Board|Whiteboard)$/)
    await expect(b.note).toHaveValue('second tab draft')
    await expect(b.button(restoreBoard)).toBeVisible()
    // Simulate one failed read. It must not clear the local draft or change the saved note.
    await b.page.evaluate(() => {
      const get = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (key.endsWith('/board/67:1')) {
          Storage.prototype.getItem = get
          throw new DOMException('Read blocked', 'SecurityError')
        }
        return get.call(this, key)
      }
    })
    await b.click(restoreBoard)
    await expect(b.main).toContainText(t('تعذّر فتح النسخة المحفوظة', 'Could not open the saved copy'))
    await expect(b.note).toHaveValue('second tab draft')
    assert.equal((await a.read('/board/67:1')).note, 'saved in first tab')
    await b.click(restoreBoard)
    await expect(b.note).toHaveValue('saved in first tab')
    await b.note.fill('edited after reload')
    await expect.poll(async () => (await a.read('/board/67:1'))?.note).toBe('edited after reload')
    for (const { page, errors, external } of tabs) {
      await settle(page)
      assert.deepEqual(errors, [])
      assert.deepEqual(external, [])
    }
    assert.equal(readFileSync(index, 'utf8'), html, 'Export changed during test')
    console.log('PASS', lang, locks ? 'Web Locks' : 'fallback', 'notebook and board conflict recovery')
  } catch (error) {
    for (const { page, errors, external } of tabs) console.error(errors, external, await page.locator('body').ariaSnapshot())
    throw error
  } finally {
    await context?.close()
  }
}

const browser = await openBrowser()
try {
  await exercise(browser, 'en', true)
  await exercise(browser, 'ar', false)
} finally {
  await browser.close()
}

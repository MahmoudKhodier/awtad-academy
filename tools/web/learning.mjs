// Exercise the existing demo export only. The harness hides Chromium and intercepts every request.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { openBrowser, pageFor, root, settle, shot } = await import('./harness.mjs')
const { expect } = await import('@playwright/test')

const scratch = join(root, '.work', 'web-learning')
const log = join(scratch, 'run.log')
mkdirSync(scratch, { recursive: true })
writeFileSync(log, '')
function record(message) {
  appendFileSync(log, message + '\n')
  console.log(message)
}

const mulk = 'تَبَـٰرَكَ ٱلَّذِى بِيَدِهِ ٱلْمُلْكُ وَهُوَ عَلَىٰ كُلِّ شَىْءٍ قَدِيرٌ'
const first = 'قُلْ هُوَ ٱللَّهُ أَحَدٌ'
const second = 'ٱللَّهُ ٱلصَّمَدُ'
const target = 'Al-Ikhlaas · Ayah 2'
const game = 'What comes next?'
const activity = game + ' · Al-Ikhlaas'

function controls(page) {
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const button = (name, scope = main) => scope.getByRole('button', { name, exact: typeof name === 'string' })
  const click = name => button(name).click()
  const inside = name => button(name, dialog).click()
  const nav = name => button(name, page.getByRole('navigation')).click()
  const field = name => dialog.getByRole('textbox', { name, exact: true })
  const see = (text, scope = main) => expect(scope.getByText(text, { exact: true })).toBeVisible()
  const selected = name => expect(button(name)).toHaveAttribute('aria-pressed', 'true')
  return { page, main, dialog, button, click, inside, nav, field, see, selected }
}

async function assignedReading({ page, dialog, button, click, inside, see, selected }) {
  await expect(button(/^(?:تجربة · تغيير الحساب التجريبي|حساب تجريبي · تبديل)$/, page)).toBeVisible()
  await see('أهلًا يا يونس')
  await see('سورة الملك')
  await see('من الآية 1 إلى 5')
  await click('افتح المصحف')
  await selected(mulk + ' ﴿١﴾')
  await expect(button(mulk + ' ﴿١﴾')).toHaveText(mulk + ' ﴿١﴾', { useInnerText: true })
  await expect(button(/﴿[٠-٩]+﴾$/)).toHaveCount(5)
  await see('الملك · الآية ١')
  await click('التفسير')
  await see('التفسير الميسر', dialog)
  await see('الملك · الآية ١', dialog)
  const commentary = dialog.getByTestId('learn-tafsir')
  await expect(commentary).toBeVisible()
  await expect(commentary).toContainText('الذي بيده مُلك الدنيا والآخرة وسلطانهما')
  await expect(dialog.getByRole('link', { name: /QuranEnc\.com/ })).toHaveAttribute('href', /\/arabic_moyassar\/67\/1$/)
  await inside('الآية التالية')
  await see('الملك · الآية ٢', dialog)
  await expect(commentary).toContainText('الذي خلق الموت والحياة')
  await expect(button('ضع علامة', dialog)).toBeInViewport({ ratio: 0.99 })
  await inside('ضع علامة')
  await expect(button('إزالة العلامة', dialog)).toBeInViewport({ ratio: 0.99 })
  await inside('إزالة العلامة')
  await inside('إغلاق')
  await see('كلمات للمراجعة')
  await see('٠ من ٥')
  await click('أتممت قراءة الورد')
  await see('٥ من ٥')
  await expect(button('تراجع عن الإتمام')).toBeEnabled()
  await see('اكتملت القراءة. سجّل الحفظ في الخطة بعد إتمامه.')
  await click('تسجيل الإنجاز في الخطة')
  await see('أنجزت 2 من 7')
  const today = /^تسجيل الإنجاز · .*حفظ · سورة الملك · من الآية 1 إلى 5$/
  await button(today).first().click()
  await see('أنجزت 3 من 7')
  await button(/^تراجع عن الإتمام · .*حفظ · سورة الملك · من الآية 1 إلى 5$/).first().click()
  await see('أنجزت 2 من 7')
  await button(/^افتح المصحف · .*حفظ · سورة الملك · من الآية 1 إلى 5$/).first().click()
  await see('٥ من ٥')
  record('Passed assigned Al-Mulk 1–5, Quran text, both tafsir entries, pinned bookmark and explicit plan completion')
}

async function choosePassage({ page, main, dialog, button, click, inside, field, see, selected }) {
  await click('تغيير الورد')
  await field('سورة أو آية').fill('الإخلاص')
  await inside(/^١١٢ الإخلاص /)
  await field('من الآية').fill('٣')
  await field('إلى الآية').fill('٢')
  await expect(button('فتح الآيات', dialog)).toBeDisabled()
  await see('اختر الآيات بالترتيب من ١ إلى ٤.', dialog)
  await field('من الآية').fill('١')
  await inside('فتح الآيات')
  await selected(first + ' ﴿١﴾')
  await expect(button('تسجيل الإنجاز في الخطة')).toHaveCount(0)
  await expect(button(/﴿[٠-٩]+﴾$/)).toHaveCount(2)
  await click(second + ' ﴿٢﴾')
  await see('الإخلاص · الآية ٢')
  await click('ضع علامة')
  await selected('إزالة العلامة')
  await button('English', page).click()
  await see(target)
  await selected(second + ' ﴿٢﴾')
  await expect(main.getByRole('img', { name: 'Bookmarked' })).toBeVisible()
  record('Passed Arabic range validation, Al-Ikhlaas 1–2, selected ayah and bookmark in English')
}

async function practise({ main, dialog, button, click, inside, see }) {
  await click('Games')
  await main.getByRole('radio', { name: game, exact: true }).click()
  await click('Start game')
  // Two ayahs give one transition. Match the shuffled options by the actual verse.
  for (const correct of [false, true]) {
    await see('Question 1 of 1', dialog)
    await see(first, dialog)
    await expect(button('Check answer', dialog)).toBeDisabled()
    await inside(correct ? /^\d+ ٱللَّهُ ٱلصَّمَدُ$/ : /^\d+ لَمْ يَلِدْ وَلَمْ يُولَدْ$/)
    await inside('Check answer')
    await see(correct ? 'That’s right!' : 'The correct answer is', dialog)
    if (correct) await see('The next ayah', dialog)
    await expect(button('Listen to the answer', dialog)).toBeEnabled()
    await see(target, dialog)
    await see(second, dialog)
    await inside('See results')
    await see(correct ? '1 of 1' : '0 of 1', dialog)
    await inside(correct ? 'Finish game' : 'Retry missed questions')
  }
  await expect(dialog).toBeHidden()
  record('Passed incorrect answer, correction, retry and successful score')
}

async function board({ page, main, dialog, button, click, inside, see }) {
  await click(/^(Board|Whiteboard)$/)
  await see('Ayah 2')
  await expect(main.getByTestId('learn-board-source')).toContainText(second)
  const area = main.getByRole('img', { name: 'Handwriting area' })
  const stroke = area.locator('svg path')
  await expect(button('Draft for teacher')).toBeDisabled()
  await click('Plain') // Exclude the ruled paper's own paths.
  await click('Black')
  await expect(stroke).toHaveCount(0)
  await area.scrollIntoViewIfNeeded()
  await settle(page)
  const box = await area.boundingBox()
  assert.ok(box, 'Missing drawing surface')
  const move = (x, y, steps = 1) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps })
  await move(0.15, 0.25)
  await page.mouse.down()
  await move(0.45, 0.75, 10)
  await move(0.85, 0.25, 10)
  await page.mouse.up()
  await expect(stroke).toBeVisible()
  const mark = await stroke.boundingBox()
  assert.ok(mark && mark.width > box.width * 0.6 && mark.height > box.height * 0.4, 'Expected a full stroke')
  const path = await stroke.getAttribute('d')
  await click('Undo')
  await expect(stroke).toHaveCount(0)
  await expect(button('Draft for teacher')).toBeDisabled()
  await click('Redo')
  await expect(stroke).toHaveAttribute('d', path)
  await expect(button('Saved boards · 1')).toBeVisible()
  await click('Draft for teacher')
  await see('Share whiteboard')
  await expect(main).toContainText('Ahmed El Khatib · Teacher of Younes Tarek')
  const image = main.getByRole('img', { name: 'Attached image' })
  await expect(image).toBeVisible()
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,iVBOR/)
  const painted = await image.evaluate(async img => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 124
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    // Look for dark ink on both arms, and clear paper above the bend.
    const ink = x => ctx.getImageData(x, 0, 1, canvas.height).data.some((v, i) => i % 4 === 0 && v < 150)
    return ink(60) && ink(130) && ctx.getImageData(90, 30, 1, 1).data[0] > 220
  })
  assert.ok(painted, 'Draft PNG is missing the expected pen stroke')
  const src = await image.getAttribute('src')
  await expect(main.getByRole('textbox', { name: 'Image caption (optional)' })).toHaveValue('')
  await click('3. Review message')
  await expect(dialog).toContainText('Ahmed El Khatib · Teacher of Younes Tarek')
  await expect(dialog.getByRole('img', { name: 'Attached image' })).toHaveAttribute('src', src)
  await expect(button('Save in demo', dialog)).toBeEnabled()
  await inside('Edit')
  await click('Remove image')
  await expect(image).toHaveCount(0)
  await expect(button('3. Review message')).toBeDisabled()
  record('Passed pen stroke, undo, redo, image-only review and empty draft protection without sending')
  return path
}

async function history({ page, main, dialog, button, click, inside, nav, see, selected }, path) {
  await nav('Today')
  await click('Full plan')
  await see('Recent activity')
  await page.reload()
  await see('Younes Tarek')
  await see('Reading')
  await see(/^(سورة الملك · من ١ إلى ٥|Al-Mulk · 1–5)$/)
  await expect(main.getByText(activity, { exact: true })).toHaveCount(2)
  await see('0%')
  await see('100%')
  await nav('Quran')
  await see(target)
  await selected('Unmark')
  await click('Bookmarks · 1')
  await expect(button('Boards · 1', dialog)).toBeVisible()
  await inside(target + ' Page 604 ' + second)
  await selected(second + ' ﴿٢﴾')
  await click(/^(Board|Whiteboard)$/)
  await see('Ayah 2')
  await expect(main.getByTestId('learn-board-source')).toContainText(second)
  await expect(main.getByRole('img', { name: 'Handwriting area' }).locator('svg path')).toHaveAttribute('d', path)
  record('Passed reload of reading and practice history, reader position, bookmark and board')
}

async function siblings({ main, dialog, button, click, inside, nav, field, see, selected }) {
  await nav('Today')
  await click('Switch student, Younes')
  await click('Switch to Leila Tarek')
  await see('Hello, Leila')
  await click('Full plan')
  await see('No reading or practice recorded yet.')
  await expect(main).not.toContainText(activity)
  await nav('Quran')
  await see('Ad-Dhuhaa · Ayah 1')
  await click('Bookmarks · 0')
  await see('Bookmark an ayah in the reader to find it here.', dialog)
  await inside('Search')
  await field('Surah or ayah').fill('112:2')
  await inside(target + ' ' + second)
  await see(target)
  await expect(button('Bookmark')).toBeEnabled()
  await click(/^(Board|Whiteboard)$/)
  await see(target)
  await expect(button('Saved boards · 0')).toBeVisible()
  await expect(button('Clear drawing')).toBeDisabled()
  await nav('Today')
  await click('Switch student, Leila')
  await click('Switch to Younes Tarek')
  await see('Hello, Younes')
  // An explicit assignment starts at its first ayah, even after reading elsewhere.
  await click('Read Quran')
  await selected(mulk + ' ﴿١﴾')
  await see('5 of 5')
  await click('Bookmarks · 1')
  await inside(target + ' Page 604 ' + second)
  await see(target)
  await selected('Unmark')
  record('Passed sibling activity, bookmark and same-ayah board isolation, then reopening the assignment')
}

async function run() {
  const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
  const bundle = html.match(/src="(?:\.\/)?_expo\/static\/js\/web\/(index-[a-f0-9]{32}\.js\?v=[a-f0-9]{20})"/)?.[1]
  assert.ok(bundle, 'Expected a packaged demo in dist')
  record('Testing ' + bundle)
  const browser = await openBrowser()
  try {
    const { page, external, errors } = await pageFor(browser, {
      role: 'parent', lang: 'ar', width: 390, height: 844, time: '2026-12-12T07:00:00Z',
    })
    try {
      const ui = controls(page)
      await assignedReading(ui)
      await choosePassage(ui)
      await practise(ui)
      const path = await board(ui)
      await history(ui, path)
      await siblings(ui)
      await settle(page)
      assert.deepEqual(errors, [], 'Unexpected browser or console errors')
      assert.deepEqual(external, [], 'Unexpected requests')
      assert.equal(readFileSync(join(root, 'dist', 'index.html'), 'utf8'), html, 'Export changed during test')
    } catch (error) {
      const file = join(scratch, 'failure-' + Date.now() + '.png')
      await shot(page, file).then(() => record('Screenshot ' + file), () => record('Screenshot unavailable'))
      if (errors.length || external.length) record(JSON.stringify({ errors, external }))
      record(await page.locator('body').ariaSnapshot().catch(() => 'Page unavailable'))
      throw error
    }
  } finally {
    await browser.close()
  }
  record('Learning passed with no browser errors or unexpected requests')
}

await run().catch(error => {
  record(error.stack || String(error))
  process.exitCode = 1
})

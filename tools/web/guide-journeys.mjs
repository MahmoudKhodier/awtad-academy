// Rehearse the Arabic quickstart on the packaged demo, entirely inside the web harness.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { base, openBrowser, pageFor, root, settle } = await import('./harness.mjs')
const { expect } = await import('@playwright/test')

const scratch = join(root, '.work', 'guide-journeys')
const log = join(scratch, 'run.log')
const guide = join(root, 'tools', 'guide', 'page.html')
const entry = join(root, 'dist', 'index.html')
// Saturday, 16:05 in Cairo. The first class, 15:00–16:00, has two pupils.
const time = '2026-12-12T14:05:00Z'
const family = 'الطالب ووليّ الأمر'
const teacher = 'المعلّم'
const office = 'الإداري'
const picker = 'اختيار الحساب'
const switchLabel = 'حساب تجريبي · تبديل'
const registration = 'تسجيل طالب جديد'

function record(message) {
  appendFileSync(log, message + '\n')
  console.log(message)
}

// Read the actual instructions without loading any image, link or script from the guide.
async function checkGuide(page, html) {
  const sections = await page.evaluate(source => {
    const template = document.createElement('template')
    template.innerHTML = source
    const tour = template.content.querySelectorAll('#tour article')
    const signup = template.content.querySelector('.scope details:has(a[href="{{app}}#login"])')
    if (!signup) throw Error('Missing sign-up instructions or account picker link')
    return [...tour, signup].map(section => ({
      id: section === signup ? 'signup' : section.id,
      login: section.querySelector('a[href="{{app}}#login"]')?.getAttribute('href'),
      instructions: (section.querySelector('ol') ?? section).textContent.replace(/\s+/g, ' '),
    }))
  }, html)
  const publication = await page.evaluate(source => {
    const template = document.createElement('template')
    template.innerHTML = source
    return template.content.querySelector('#publish-tour')?.textContent.replace(/\s+/g, ' ')
  }, html)
  assert.match(publication || '', /المعلّم.*جدول الحصص.*يونس طارق.*فتح الحصة.*تسجيل الحضور.*حاضر.*حفظ الحضور.*تقييم الطلاب.*ملاحظات للأسرة.*نشر التقرير.*إنهاء الحصة.*الطالب ووليّ الأمر.*آخر تقييم/)
  const steps = {
    accounts: [picker, 'التصفّح كزائر', 'الدخول', picker, 'تجربة', switchLabel],
    reading: [family, 'اليوم', 'افتح المصحف', 'التفسير', 'إخفاء', 'اليوم', 'الخطة كاملة', 'تسجيل الإنجاز'],
    lesson: [teacher, 'تسجيل الحضور', 'حاضر', 'حفظ الحضور', 'تقييم الطلاب', 'درجات', 'حفظ مسودة'],
    requests: [office, 'الطلبات', 'طلبات الأسر', 'قيد المراجعة', 'تغيير موعد', 'مراجعة الطلب', 'رجوع'],
    signup: [registration, 'حلقات القرآن أونلاين', 'جرّب طلب الانضمام', 'املأ ببيانات تجريبية',
      'اختيار تفاصيل الطلب', 'راجع الطلب', 'احفظ على هذا الجهاز', 'نسخ المرجع', 'اختيار حساب تجريبي',
      office, 'طلبات الالتحاق', 'متابعة التسجيل'],
  }
  assert.deepEqual(sections.map(s => s.id).sort(), Object.keys(steps).sort())
  for (const { id, login, instructions } of sections) {
    assert.equal(login, '{{app}}#login', id + ' account link')
    let start = 0
    for (const label of steps[id]) {
      const index = instructions.indexOf(label, start)
      assert.ok(index >= 0, id + ' missing or out of order in guide: ' + label)
      start = index + label.length
    }
  }
}

function controls(page, phone) {
  const main = page.getByRole('main')
  const button = (name, scope = main) => scope.getByRole('button', { name, exact: true })
  const see = (text, scope = main) => expect(scope.getByText(text, { exact: true })).toBeVisible()
  const field = name => main.getByRole('textbox', { name, exact: true })
  const click = async (label, scope = main) => {
    const target = button(label, scope)
    await see(label, target)
    await target.click()
  }
  const nav = name => click(name, page.getByRole('navigation'))
  async function screen(hash, title) {
    await page.waitForURL(base + 'index.html#' + hash)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  }
  async function login() {
    await screen('login', picker)
    await see('جرّب أوتاد بدون كلمة مرور')
    await expect(main.locator('input, textarea')).toHaveCount(0)
  }
  async function choose(role) {
    const choice = button(new RegExp('^' + role + ' '))
    await see(role, choice)
    await choice.click()
    await page.waitForURL(base + 'index.html#today')
    await see('اليوم', page.getByRole('navigation'))
    await expect(button('اليوم', page.getByRole('navigation'))).toHaveAttribute('aria-current', 'page')
  }
  async function switchAccount() {
    const target = button(phone ? 'تجربة · تغيير الحساب التجريبي' : switchLabel, page)
    await see(phone ? 'تجربة' : switchLabel, target)
    await target.click()
    await login()
  }
  return { page, phone, main, button, field, click, nav, see, screen, login, choose, switchAccount }
}

async function accounts({ page, phone, button, click, nav, see, login, choose, switchAccount }) {
  for (const role of [family, teacher, office, 'الإدارة']) await see(role, button(new RegExp('^' + role + ' ')))
  await choose('الإدارة')
  await see('متابعة الإدارة')
  await page.reload()
  await see('متابعة الإدارة')
  await switchAccount()
  await see('حسابك', button(/^الإدارة /))
  await click('التصفّح كزائر')
  await see('اختر نشاطًا')
  await nav(phone ? 'الدخول' : picker)
  await login()
}

async function reading({ page, button, click, nav, see, screen, choose }) {
  await choose(family)
  await see('ورد اليوم')
  await see('سورة الملك')
  await see('من الآية 1 إلى 5')
  await click('افتح المصحف')
  await screen('learning', 'مصحف الطالب')
  await expect(button(/﴿[٠-٩]+﴾$/)).toHaveCount(5)
  const dialog = page.getByRole('dialog')
  await click('التفسير')
  await see('الملك · الآية ١', dialog)
  await expect(dialog.getByTestId('learn-tafsir')).toContainText('الذي بيده مُلك الدنيا والآخرة وسلطانهما')
  await button('إغلاق', dialog).click()
  const hide = button('إخفاء الكلمات')
  await see('إخفاء', hide)
  await hide.click()
  await see('المس كل غطاء لتكشف الكلمة.', dialog)
  await click('الكلمة التالية', dialog)
  await expect(button(/^أخفِ الكلمة ١ · /, dialog)).toBeVisible()
  await button('إغلاق', dialog).click()
  await nav('اليوم')
  await click('الخطة كاملة')
  await screen('plan', 'خطة الورد')
  await see('أنجزت 2 من 7')
  const done = button(/^تسجيل الإنجاز · .*حفظ · سورة الملك · من الآية 1 إلى 5$/).first()
  await see('تسجيل الإنجاز', done)
  await done.click()
  await see('أنجزت 3 من 7')
  await expect(button(/^تراجع عن الإتمام · .*حفظ · سورة الملك · من الآية 1 إلى 5$/).first()).toBeVisible()
}

async function lesson({ page, main, button, click, see, field, screen, choose }) {
  await choose(teacher)
  await see('حلقة التأسيس')
  await see('3:00 م')
  await click('تسجيل الحضور')
  await screen('attendance', 'تسجيل الحضور')
  const save = button('حفظ الحضور')
  await expect(save).toBeDisabled()
  const first = 'سليم طارق'
  const mark = (student, status) => click(status, main.getByRole('group', { name: 'الحضور · ' + student }))
  await mark(first, 'حاضر')
  await see('تم التسجيل · 1/2 · لم يُحفظ بعد')
  await expect(save).toBeDisabled()
  await mark('عمر سيف', 'حاضر')
  await see('تم التسجيل · 2/2 · لم يُحفظ بعد')
  await click('حفظ الحضور')
  await screen('lesson', 'تفاصيل الحلقة')
  await expect(main.getByText('حاضر · مسودة', { exact: true })).toHaveCount(2)
  await click('تقييم الطلاب')
  await screen('evaluate', 'تقييم الحلقة')
  await see(first)
  const scores = { الحفظ: '8', المراجعة: '9', التجويد: '7', الالتزام: '10', الأخلاق: '0' }
  for (const [label, score] of Object.entries(scores)) await field(label).fill(score)
  const draft = 'حفظ مسودة ل' + first
  await expect(button(draft + ' ثم التالي')).toBeVisible()
  await click(draft)
  await screen('lesson', 'تفاصيل الحلقة')
  await see('تقارير منشورة · 0/2')
  await see('تقييم قيد الإعداد')
  await see('حضور فقط')
  // Read back the draft without publishing it or advancing to the next student.
  await click('متابعة تقييم ' + first)
  await see(first)
  for (const [label, score] of Object.entries(scores)) await expect(field(label)).toHaveValue(score)
  await button(/^الرجوع(?: Esc)?$/, page).click()
  await screen('lesson', 'تفاصيل الحلقة')
  await see('تقارير منشورة · 0/2')
}

async function publishAndReturn(ui) {
  await publish(ui, true)
}

async function publish({ page, main, button, click, see, field, screen, choose, switchAccount, nav }, beforeEnd = false) {
  const pupil = 'يونس طارق'
  const note = 'تدرّب على الوقف في نهاية كل آية.'
  await choose(teacher)
  await click('جدول الحصص')
  await field('ابحث عن حصة أو طالب أو تاريخ').fill(pupil)
  await expect(main.getByText(pupil, { exact: true }).first()).toBeVisible()
  await button(/^فتح الحصة · /).first().click()
  await screen('lesson', 'تفاصيل الحلقة')
  await see(pupil)
  // The 16:05 Cairo fixture schedules Younes at 20:00 for 30 minutes.
  // Advance only this page, after the schedule has been created. Fixed time
  // leaves the button's real timeout running, so it can recheck at the boundary.
  const end = Date.parse('2026-12-12T18:30:00Z')
  await page.clock.setFixedTime(new Date(end - 500))
  await click('تسجيل الحضور')
  await click('حاضر')
  await click('حفظ الحضور')
  await click('تقييم الطلاب')
  const scores = { الحفظ: '6', المراجعة: '7', التجويد: '8', الالتزام: '9', الأخلاق: '7.5' }
  for (const [label, score] of Object.entries(scores)) await field(label).fill(score)
  await field('ملاحظات للأسرة').fill(note)
  await click('نشر التقرير · ' + pupil)
  await see('تقارير منشورة · 1/1')
  const finish = button('إنهاء الحصة')
  await expect(finish).toBeDisabled()
  await see('يمكن إنهاء الحصة في موعد انتهائها بتوقيت القاهرة · 12 ديسمبر 2026 · 8:30 م')
  if (beforeEnd) {
    await nav('اليوم')
  } else {
    await page.clock.setFixedTime(new Date(end))
    await expect(finish).toBeEnabled()
    await click('إنهاء الحصة')
  }
  await page.waitForURL(base + 'index.html#today')
  await switchAccount()
  await choose(family)
  const latest = page.getByTestId('latest-assessment')
  await see(note, latest)
  await latest.getByText('آخر تقييم', { exact: true }).click()
  const report = page.getByTestId('lesson-report')
  for (const value of [pupil, note, '75%']) await see(value, report)
  // Record IDs stay out of the URL. A fresh page returns to Today.
  await page.reload()
  await page.waitForURL(base + 'index.html#today')
  await see(note, latest)
  await latest.getByText('آخر تقييم', { exact: true }).click()
  await see(note, report)
}

async function requests({ page, phone, main, button, click, nav, see, field, screen, choose }) {
  await choose(office)
  await nav(phone ? 'الطلبات' : 'طلبات الأسر')
  await screen('requests', 'طلبات الأسر')
  await click('قيد المراجعة')
  await see('نور مصطفى')
  await see('تغيير موعد')
  const queue = await main.innerText()
  await click('مراجعة الطلب')
  await see('١. مراجعة الطلب · تغيير موعد')
  await see('يتعارض موعد الحلقة مع تدريب المدرسة.')
  await see('الثلاثاء، 15 ديسمبر · 6:00 م · 30 دقيقة')
  await see('الأربعاء، 16 ديسمبر · 8:30 م')
  for (const label of ['موافقة', 'رفض', /^اعتماد التغيير · .*8:30 م$/]) await see(label, button(label))
  await expect(field('الرد الذي يظهر للأسرة')).toHaveValue('')
  await click('رجوع')
  await expect(button('مراجعة الطلب')).toBeVisible()
  assert.equal(await main.innerText(), queue, 'Back changed the pending list')
  await page.reload()
  await expect(button('مراجعة الطلب')).toBeVisible()
  assert.equal(await main.innerText(), queue, 'Pending list changed after reload')
}

async function signup({ page, main, button, click, see, screen, field, login, choose }) {
  await button(/^تسجيل طالب جديد /).click()
  await screen('programs', 'أنشطة الأكاديمية')
  const online = button(/^حلقات القرآن أونلاين /)
  await see('حلقات القرآن أونلاين', online)
  await online.click()
  await screen('program/online', 'تفاصيل النشاط')
  await click('جرّب طلب الانضمام')
  await screen('register', 'طلب الالتحاق')
  await see('الخطوة 1 من 3 · بيانات الطالب')
  await click('املأ ببيانات تجريبية')
  await click('اختيار تفاصيل الطلب')
  await see('الخطوة 2 من 3 · تفاصيل الطلب')
  await click('راجع الطلب')
  await see('الخطوة 3 من 3 · مراجعة الطلب')
  await see('Sam Example Demo')
  const consent = main.getByRole('checkbox', { name: 'راجعت الشروط والبيانات وأؤكد أنها للتجربة فقط.', exact: true })
  // The review checkbox is mandatory. Verify the guard before using it.
  await click('احفظ على هذا الجهاز')
  await see('أكّد مراجعة الطلب والشروط أولًا.')
  await expect(consent).toHaveAttribute('aria-checked', 'false')
  await consent.press('Space')
  await expect(consent).toBeChecked()
  await consent.press('Space')
  await expect(consent).not.toBeChecked()
  await consent.click()
  await expect(consent).toBeChecked()
  await click('احفظ على هذا الجهاز')
  await screen('registered', 'متابعة الطلب')
  await see('حُفظ الطلب على جهازك')
  const reference = await main.getByText(/^application-[a-z0-9-]+$/).innerText()
  await click('نسخ المرجع')
  await see('تم نسخ المرجع.')
  const copied = await page.evaluate(() => window.guideCopies)
  assert.deepEqual(copied, [reference])
  await click('اختيار حساب تجريبي')
  await login()
  await choose(office)
  await button(/^طلبات الالتحاق(?: \d+)?$/).click()
  await screen('enrollments', 'طلبات الالتحاق')
  await expect(button('متابعة التسجيل')).toHaveCount(2)
  await field('ابحث بمرجع الطلب أو الاسم أو الهاتف أو البرنامج').fill(copied[0])
  await expect(button('متابعة التسجيل')).toHaveCount(1)
  await see('Sam Example Demo')
  await click('متابعة التسجيل')
  await see(reference)
  await see('جديد')
  await see('Guardian Example')
  await expect(button('مراجعة القبول والمواعيد')).toBeVisible()
}

export async function runJourneys(browser) {
  mkdirSync(scratch, { recursive: true })
  writeFileSync(log, '')
  const html = readFileSync(entry, 'utf8')
  const bundle = html.match(/src="(?:\.\/)?_expo\/static\/js\/web\/(index-[a-f0-9]{32}\.js\?v=[a-f0-9]{20})"/)?.[1]
  assert.ok(bundle, 'Expected a packaged demo in dist')
  record('Testing ' + bundle + ' at ' + time)
  const instructions = readFileSync(guide, 'utf8')
  for (const [width, height] of [[320, 700], [1366, 900]]) {
    for (const journey of [accounts, reading, lesson, publish, publishAndReturn, requests, signup]) {
      const { page, external, errors } = await pageFor(browser, { width, height, lang: 'ar', role: 'parent', hash: 'login', time })
      try {
        await page.context().setOffline(true)
        page.context().on('page', () => external.push('popup'))
        page.on('websocket', () => external.push('websocket'))
        page.on('request', request => {
          if (request.method() !== 'GET') external.push(request.method())
        })
        if (journey === signup) await page.evaluate(() => {
          window.guideCopies = []
          Object.defineProperty(navigator, 'clipboard', { value: {
            async writeText(value) { window.guideCopies.push(value) },
          } })
        })
        const ui = controls(page, width <= 500)
        await ui.login()
        if (journey === accounts) await checkGuide(page, instructions)
        await journey(ui)
        await settle(page)
        assert.deepEqual(external, [], 'Unexpected request or popup')
        assert.deepEqual(errors, [], 'Browser errors')
        record('Passed ' + width + 'x' + height + ' ' + journey.name)
      } catch (error) {
        record(JSON.stringify({ width, journey: journey.name, route: new URL(page.url()).hash, external, errors }))
        record((await page.getByRole('heading').allInnerTexts()).join(' · '))
        throw error
      } finally {
        await page.context().close()
      }
    }
  }
  assert.equal(readFileSync(entry, 'utf8'), html, 'Export changed during test')
  assert.equal(readFileSync(guide, 'utf8'), instructions, 'Guide changed during test')
  record('All Arabic guide journeys passed without external requests or browser errors.')
}

if (import.meta.main) {
  const browser = await openBrowser()
  try {
    await runJourneys(browser)
  } catch (error) {
    record(error.stack || String(error))
    process.exitCode = 1
  } finally {
    await browser.close()
  }
}

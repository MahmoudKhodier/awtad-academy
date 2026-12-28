// Existing packaged demo only. All journeys run as a visitor in disposable harness contexts.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { base, openBrowser, pageFor, root, settle } = await import('./harness.mjs')

const scratch = join(root, '.work', 'visitor')
const log = join(scratch, 'run.log')
mkdirSync(scratch, { recursive: true })
writeFileSync(log, '')
function record(message) {
  appendFileSync(log, message + '\n')
  console.log(message)
}

async function isolate({ page, external, errors }) {
  // The harness serves files from disk. Also keep popups offline and catch attempts
  // to open external apps even if the browser would block them before a request.
  await page.context().setOffline(true)
  page.context().on('page', () => external.push('new page'))
  page.on('websocket', () => external.push('websocket'))
  page.on('request', request => {
    if (request.method() !== 'GET') external.push(request.method())
  })
  await page.evaluate(() => {
    const probe = window.visitorProbe = { opened: 0, attempts: [], deny: false }
    window.open = () => { probe.opened++; return null }
    document.execCommand = () => false
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(value) {
        probe.attempts.push(value)
        if (probe.deny) throw new DOMException('Denied by test', 'NotAllowedError')
      },
    } })
  })
  return async () => {
    await settle(page)
    assert.deepEqual(external, [], 'Unexpected request or popup')
    assert.deepEqual(errors, [], 'Unexpected browser or console errors')
    assert.equal(await page.evaluate(() => window.visitorProbe.opened), 0, 'Attempted external launch')
  }
}

function controls(page, lang) {
  const t = (ar, en) => lang === 'ar' ? ar : en
  const main = page.getByRole('main')
  const button = (name, scope = main) => scope.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const nav = name => button(name, page.getByRole('navigation')).click()
  const see = (text, scope = main) => scope.getByText(text, { exact: true }).waitFor()
  const at = route => page.waitForURL(base + 'index.html#' + route)
  async function back(route) {
    await click(t('رجوع', 'Back'))
    await at(route)
  }
  async function draft(message, route) {
    await at('contact')
    await see(t('نص الرسالة كاملًا', 'Full message'))
    await see(message)
    // Only inspect the launch control. Leave via the preview's own Back button.
    await button(t('فتح المسودة في واتساب', 'Open in WhatsApp')).waitFor()
    const preview = await main.innerText()
    await back(route)
    return preview
  }
  return { page, t, main, button, click, nav, see, at, back, draft }
}

async function credits({ page, t, button, click, main, at, back }) {
  await at('home')
  await click(t('الخصوصية', 'Privacy'))
  await at('privacy')
  const toggle = button(t('تراخيص الخطوط', 'Font licenses'))
  const licenses = JSON.parse(readFileSync(join(root, 'src/catalog/fontLicenses.json'), 'utf8'))
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await toggle.click()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  for (const [name, notice] of Object.entries(licenses)) {
    const heading = main.getByRole('heading', {name, exact:true})
    await heading.waitFor()
    const text = main.getByText(notice.trim(), {exact:true})
    assert.equal(await text.textContent(), notice)
    assert.equal(await text.evaluate(node => getComputedStyle(node).userSelect), 'text')
    assert.ok(await text.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await toggle.click()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await main.getByText('IBM Plex Sans Arabic', {exact:true}).count(), 0)
  await back('home')
}

async function compare({ main, t, button, click, see, at, draft }) {
  await at('home')
  await click(t('مقارنة الأنشطة', 'Compare programs'))
  await at('programs')
  const online = button(t(/^حلقات القرآن أونلاين /, /^Quran online /))
  await see(t('فردي على زووم · حلقتان أسبوعيًا، 30 دقيقة لكل حلقة', 'One to one on Zoom · Two 30-minute lessons a week'), online)
  await see(t('اسأل عن رسوم الشهر ونصف الشهر', 'Ask for monthly or half-month fees'), online)
  const ages = t('اسأل الإدارة عن السن والوقت', 'Ask the office about ages and times')
  await see(ages,online)
  const football = button(t(/^أكاديمية كرة القدم /, /^Football academy /))
  await see(ages,football)
  assert.match(await football.innerText(),t(/التجمع الأول/,/First Settlement/))
  await online.click()
  await at('program/online')
  const fees = button(t('استفسر عن الرسوم والمواعيد', 'Ask about fees and times'))
  const terms = t('اسأل عن رسوم الشهر ونصف الشهر.', 'Ask about monthly or half-month fees.')
  await see(t('اسأل الإدارة عن السن المناسب والمواعيد المتاحة قبل التقديم.', 'Check age eligibility and availability with the office before applying.'))
  await see(terms)
  const facts = main.getByTestId('catalog-facts')
  assert.ok((await facts.innerText()).includes(terms))
  assert.ok((await facts.boundingBox()).y < (await main.getByTestId('catalog-start').boundingBox()).y,
    'Expected schedule and fee details before the request')

  const individual = t('جرّب طلب الانضمام', 'Try an application')
  const group = t('تجربة · ابدأ الاستفسار', 'Demo · Start group enquiry')
  await button(individual).waitFor()
  await fees.click()
  await draft(t('السلام عليكم، ما السن المناسب والمواعيد والرسوم لحلقات القرآن الفردية على زووم؟',
    'Hello, what ages, times and fees apply to one-to-one Quran lessons on Zoom?'), 'program/online')
  await button(individual).waitFor()
  const groupChoice = button(t('استفسار عن مجموعة', 'Ask about a group'))
  assert.equal(await groupChoice.getAttribute('aria-pressed'), 'false')
  await groupChoice.click()
  assert.equal(await groupChoice.getAttribute('aria-pressed'), 'true')
  await button(group).waitFor()
  await fees.click()
  await draft(t('السلام عليكم، هل توجد حلقات قرآن جماعية أونلاين؟ وما السن المناسب والمواعيد والرسوم؟',
    'Hello, do you offer online Quran groups? What are the ages, times and fees?'), 'program/online')
  await button(group).waitFor()
}

async function signInHelp({ page, t, main, button, click, nav, see, at, back }) {
  await nav(t('الدخول', 'Sign in'))
  for (const route of ['login', 'help']) {
    if (route === 'help') await click(t(/^مساعدة في الدخول /, /^Sign-in help /))
    await at(route)
    await see(route === 'login' ? t('جرّب أوتاد بدون كلمة مرور', 'Try Awtad without a password')
      : t('إزاي أدخل حسابي؟', 'How do I sign in?'))
    const fields = main.locator('input, textarea')
    assert.equal(await fields.count(), route === 'help' ? 1 : 0, 'Only the question search field is expected')
    if (route === 'help') {
      await main.getByRole('textbox', { name: t('ابحث عن سؤالك', 'Search for a question') }).waitFor()
      const staffHelp = button(t('أنا معلّم أو إداري أو مدير، كيف أدخل؟', 'How do staff sign in?'))
      assert.equal(await staffHelp.getAttribute('aria-expanded'), 'true')
      assert.match(await main.innerText(), t(/رابط دخول الفريق/, /staff link/))
      await click(t('إزاي أدخل حسابي؟','How do I sign in?'))
      assert.equal(await staffHelp.getAttribute('aria-expanded'), 'false')
    }
    assert.match(await main.innerText(), t(/متابعة الطالب.*بحساب جوجل/, /Student follow-up.*Google account/))
    await click(route === 'login' ? t(/^دخول الأسرة بحساب الأكاديمية /, /^Sign in with a family account /)
      : t('مراجعة رابط الموقع الرسمي', 'Review the official website link'))
    await at('contact')
    await see(t('موقع أوتاد الرسمي', 'Official Awtad website'))
    await page.getByText(t('دخول الأسرة','Family sign-in'), {exact:true}).waitFor()
    assert.match(await main.innerText(), t(/متابعة الطالب[\s\S]*بحساب جوجل/, /Student follow-up[\s\S]*Google account/))
    await see('https://awtad-academy.vercel.app/')
    await button(t('فتح الرابط الخارجي', 'Open external link')).waitFor()
    await back(route)
  }
}

async function emailTopics({ t, button, click, nav, see, at, back }) {
  await nav(t('تواصل', 'Contact'))
  await at('contact')
  const topics = [
    [t('استفسار عام', 'General enquiry'), t('السلام عليكم، لديّ استفسار عن أنشطة أكاديمية أوتاد.',
      'Hello, I have a question about Awtad Academy’s programmes.')],
    [t('استفسار عن الاسترداد', 'Ask about a refund'), t('السلام عليكم، أود معرفة شروط الاسترداد المطبّقة على اشتراكي وخطوات تقديم الطلب.',
      'Hello, which refund terms apply to my subscription and how do I submit a request?')],
    [t('استفسار عن بيانات الطالب', 'Ask about student data'), t('السلام عليكم، كيف أطلب نسخة من بيانات الطالب أو تصحيحها أو حذفها؟',
      'Hello, how do I request a copy, correction or deletion of a student’s data?')],
  ]
  for (const [topic, message] of topics) {
    await click(topic)
    await see(t('نص الرسالة كاملًا', 'Full message'))
    await see('awtadteam9@gmail.com')
    await see(message)
    await button(t('فتح مسودة البريد', 'Open email draft')).waitFor()
    await back('contact')
    await button(topic).waitFor()
  }
}

async function football({ page, t, main, click, nav, see, at, draft }) {
  const home = t('الرئيسية', 'Home')
  const choose = t('اختيار تفاصيل الطلب', 'Choose request details')
  const stepTwo = t('الخطوة 2 من 3 · تفاصيل الطلب', 'Step 2 of 3 · Request details')
  const trial = t('طلب تمرينة تجريبية مجانية', 'Request a free trial')
  const sample = ['Sam Example Demo', 'Guardian Example', 'guardian@example.test', '+12025550123']
  const terms = main.getByRole('checkbox', { exact: true, name: t('راجعت الشروط والبيانات وأؤكد أنها للتجربة فقط.',
    'I reviewed the terms and confirm these details are fictional.') })
  async function startTrial(repeat = false) {
    await nav(t('الأنشطة', 'Programs'))
    await click(t(/^أكاديمية كرة القدم /, /^Football academy /))
    await at('program/football')
    await see(t('يُحفظ على جهازك فقط، من غير إرسال أو حجز.', 'Saved on this device only. Nothing is sent or booked.'))
    const facts = main.getByTestId('catalog-facts')
    assert.match(await facts.innerText(), t(/السبت والأربعاء/,/Saturday and Wednesday/))
    assert.match(await facts.innerText(), /1,350/)
    assert.ok((await facts.boundingBox()).y < (await main.getByTestId('catalog-start').boundingBox()).y)
    await click(repeat ? t('بدء طلب جديد','Start another request') : t('جرّب طلب تمرينة مجانية', 'Try a free trial request'))
    await at('register')
    await click(t('املأ ببيانات تجريبية', 'Use sample details'))
    await click(choose)
    await see(stepTwo)
  }
  async function reviewTrial() {
    await click(t('راجع الطلب', 'Review request'))
    await at('register')
    await see(t('الخطوة 3 من 3 · مراجعة الطلب', 'Step 3 of 3 · Review request'))
    for (const detail of [...sample, trial, t('السبت', 'Saturday'), '17:30']) await see(detail)
    await terms.click()
    assert.ok(await terms.isChecked())
  }

  const addresses = []
  const recordRoute = frame => {
    if (frame === page.mainFrame()) addresses.push(frame.url())
  }
  page.on('framenavigated', recordRoute)
  await startTrial()
  await nav(home)
  await at('home')
  await main.getByTestId('catalog-resume-football-trial').click()
  await at('register')
  await see(stepTwo)
  await click(t('الخطوة السابقة', 'Previous step'))
  await see(t('الخطوة 1 من 3 · بيانات الطالب', 'Step 1 of 3 · Student details'))
  const values = await main.locator('input').evaluateAll(inputs => inputs.map(input => input.value))
  for (const detail of sample) assert.ok(values.includes(detail), 'Sample field missing after resuming')
  // An earlier step reached from a resumed form should lead back to Home,
  // not re-open the next step in a loop.
  await click(t('رجوع', 'Back'))
  await at('home')
  await main.getByTestId('catalog-resume-football-trial').click()
  await click(choose)
  await see(stepTwo)
  await click(t('الخطوة السابقة', 'Previous step'))
  await click(t('رجوع', 'Back'))
  await at('home')
  await main.getByTestId('catalog-resume-football-trial').click()
  await click(choose)
  await see(stepTwo)
  await reviewTrial()
  await click(t('احفظ على هذا الجهاز', 'Save on this device'))
  await at('registered')
  await see(t('حُفظ الطلب على جهازك', 'Saved on this device'))
  await see(t('لم يُرسل طلب أو تُحجز حصة أو يُدفع مبلغ. للمتابعة على هذا الجهاز، انسخ المرجع واختر «الإداري»، ثم ابحث به في «طلبات الالتحاق».',
    'No request was sent, place booked or payment made. Copy the reference, choose Coordinator, then search for it in Registrations on this device.'))

  await see(t('اختيار حساب تجريبي', 'Choose a demo account'))
  const reference = main.getByText(/^application-[a-z0-9-]+$/)
  const id = await reference.innerText()
  const attempts = () => page.evaluate(() => window.visitorProbe.attempts)
  const copy = t('نسخ المرجع', 'Copy reference')
  assert.deepEqual(await attempts(), [], 'Copied before explicit action')
  await click(copy)
  await see(t('تم نسخ المرجع.', 'Reference copied.'))
  assert.deepEqual(await attempts(), [id])
  await page.evaluate(() => { window.visitorProbe.deny = true })
  await click(copy)
  await see(t('تعذّر النسخ. حدّد المرجع وانسخه يدويًا.', 'Couldn’t copy. Select the reference and copy it manually.'))
  assert.deepEqual(await attempts(), [id, id])
  await see(id)
  assert.equal(await reference.evaluate(node => getComputedStyle(node).userSelect), 'text')

  await click(t(/^واتساب كرة القدم(?: |$)/, /^Ask about football(?: |$)/))
  const preview = await draft(t('السلام عليكم، ما الأعمار المناسبة لتدريب كرة القدم؟ وفي أي ساعة تبدأ التمرينة التجريبية المجانية؟',
    'Hello, which ages can join football training and what time does the free trial start?'), 'registered')
  for (const value of [...sample, id]) assert.ok(!preview.includes(value), 'Application data in separate enquiry')

  async function reopenReceipt(control) {
    await main.getByTestId(control).click()
    await at('registered')
    assert.equal(await reference.innerText(), id, 'Expected the original application reference')
  }
  await nav(home)
  await at('home')
  await see(t('متابعة طلب · عرض المرجع','Track a request · View reference'))
  assert.equal(await main.getByTestId('catalog-track').count(),1)
  await reopenReceipt('catalog-track')
  await page.keyboard.press('F2')
  await at('search')
  await main.getByRole('textbox').fill(id)
  await reopenReceipt('hit-0')

  await startTrial(true)
  await reviewTrial()
  const repeat = main.getByTestId('catalog-repeat-confirm')
  await repeat.waitFor()
  assert.equal(await repeat.isChecked(), false, 'Repeat consent must be explicit')
  assert.ok(await main.getByTestId('catalog-next').isDisabled(), 'Terms alone must not allow another save')
  await reopenReceipt('catalog-previous-receipt')
  page.off('framenavigated', recordRoute)
  const privateValues = [...sample, id].map(value => value.replace(/^\+/, ''))
  for (const address of addresses) {
    const decoded = decodeURIComponent(address.replaceAll('+', ' '))
    for (const value of privateValues) assert.ok(!decoded.includes(value), 'Application data in address')
  }
}

async function run() {
  const entry = join(root, 'dist', 'index.html')
  const html = readFileSync(entry, 'utf8')
  const bundle = html.match(/src="(?:\.\/)?_expo\/static\/js\/web\/(index-[a-f0-9]{32}\.js\?v=[a-f0-9]{20})"/)?.[1]
  assert.ok(bundle, 'Expected a packaged demo in dist')
  record('Testing ' + bundle)
  const browser = await openBrowser()
  try {
    for (const lang of ['ar', 'en']) for (const [width, height] of [[320, 700], [390, 844]]) {
      record('Visitor ' + lang + ' ' + width + 'x' + height)
      const scene = await pageFor(browser, { role: 'visitor', lang, width, height, time: '2026-12-12T07:00:00Z' })
      const { page, external, errors } = scene
      try {
        const check = await isolate(scene)
        const ui = controls(page, lang)
        await check()
        for (const journey of [credits, compare, signInHelp, emailTopics, football]) {
          await journey(ui)
          await check()
          record('Passed ' + journey.name)
        }
      } catch (error) {
        record(JSON.stringify({ route: new URL(page.url()).hash, external, errors }))
        throw error
      } finally {
        await page.context().close()
      }
    }
    assert.equal(readFileSync(entry, 'utf8'), html, 'Export changed during test')
  } finally {
    await browser.close()
  }
  record('Visitor journeys passed without external requests or launches')
}

await run().catch(error => {
  record(error.stack || String(error))
  process.exitCode = 1
})

// Exercise the packaged demo through its own controls, in a single fresh browser context.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { openBrowser, pageFor, root, shot } = await import('./harness.mjs')
const { expect } = await import('@playwright/test')

const scratch = join(root, '.work', 'journeys')
const log = join(scratch, 'run.log')
mkdirSync(scratch, { recursive: true })
writeFileSync(log, '')
function record(message) {
  appendFileSync(log, message + '\n')
  console.log(message)
}

const family = 'Student and family'
const pupil = 'Younes Tarek'
const sibling = 'Leila Tarek'
const original = 'Saturday 12 December · 5:00 PM'
const moved = 'Sunday 13 December · 2:00 PM'
const appointment = '13 Dec 2026 · 2:00 PM'
const reason = 'An earlier time works better for this week.'
const reply = 'Sunday at two is confirmed for this week only.'
const note = 'Practise the first three verses with a pause at each ending.'
const scores = { Memorization: '6', Revision: '7', Tajweed: '8', Commitment: '9', Manners: '7.5' }
const notice = 'Please bring a notebook to the next lesson.'

function controls(page) {
  const main = page.getByRole('main')
  const button = (name, scope = main) => scope.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const nav = name => button(name, page.getByRole('navigation')).click()
  const field = name => main.getByRole('textbox', { name, exact: true })
  const see = text => expect(main.getByText(text, { exact: true })).toBeVisible()
  async function switchRole(name) {
    await button('Switch demo account', page).click()
    await click(new RegExp('^' + name + ' '))
    await page.waitForURL(/#today$/)
  }
  return { page, main, button, click, nav, field, see, switchRole }
}

async function reschedule({ page, main, button, click, nav, field, see, switchRole }) {
  await see('Hello, Younes')
  await nav('Schedule')
  const before = button('Today · ' + original + ' · Scheduled')
  const freeSlot = 'Monday 14 December · 8:30 PM'
  const immediate = button(freeSlot + ' · Scheduled')
  const after = button(moved + ' · Scheduled')
  const bookings = button(/ · (?:Scheduled|Subscription ended)$/)
  await expect(button(/ · Scheduled$/)).toHaveCount(5)
  await expect(button('Tuesday 29 December · 5:00 PM · Subscription ended')).toBeVisible()
  await expect(before).toBeVisible()
  await expect(bookings).toHaveCount(6)
  const timetable = await bookings.allInnerTexts()
  await click('Reschedule')
  await expect(button('Confirm free lesson change')).toBeDisabled()
  await expect(button('Send request to office')).toHaveCount(0)
  await click(freeSlot)
  await see('One free lesson move · Effective on confirmation')
  await see('14 Dec 2026 · 8:30 PM')
  await expect(button('Confirm free lesson change')).toBeEnabled()
  await nav('Schedule')
  await expect(bookings).toHaveText(timetable, { useInnerText: true })
  await expect(immediate).toHaveCount(0)
  await page.goBack()
  await see('14 Dec 2026 · 8:30 PM')
  await click('Confirm free lesson change')
  await see('Approved')
  await see('Free · No receipt needed')
  await see('Lesson moved and teacher notified.')
  await expect(button('Cancel request')).toHaveCount(0)
  await click('View schedule')
  await expect(immediate).toBeVisible()
  await expect(before).toHaveCount(0)
  await page.reload()
  await expect(immediate).toBeVisible()
  await expect(bookings).toHaveCount(6)
  const updated = await bookings.allInnerTexts()
  assert.deepEqual(updated.slice(1), timetable.slice(1), 'Another booking changed after the free move')
  record('Passed immediate free change, no receipt, confirmation and reload')

  // An outstanding question on this lesson makes another one-off move require office review.
  await click(freeSlot + ' · Scheduled')
  await click('Ask the office')
  await field('Your question for the office').fill('Will the teacher stay the same if this lesson moves?')
  await click('Send question to office')
  await see('Pending review')
  await nav('Schedule')
  await click('Reschedule')
  await expect(button('Send request to office')).toBeDisabled()
  await expect(button('Confirm free lesson change')).toHaveCount(0)
  await click(moved)
  await field('Reason for the change (optional)').fill(reason)
  await see(appointment)
  await click('Send request to office')
  await see('Pending review')
  await expect(button('Cancel request')).toBeEnabled()
  await click('View schedule')
  await expect(immediate).toBeVisible()
  await expect(after).toHaveCount(0)
  await expect(bookings).toHaveText(updated, { useInnerText: true })
  await page.goBack()
  await see('Pending review')
  record('Passed one-off request, unchanged pending calendar and browser Back')

  await switchRole('Coordinator')
  await nav('Family requests')
  await click('Scheduling')
  await field('Find a student or request type').fill(pupil)
  await click('Review request')
  await see(pupil)
  await expect(main).toContainText(reason)
  await see('Requested')
  await see(moved)
  await click('Apply change · ' + moved)
  await see('Write a reply to the family.')
  await field('Reply visible to the family').fill(reply)
  await click('Apply change · ' + moved)
  await see('Approved')
  await see(reply)

  await switchRole(family)
  await nav('My requests')
  await click(/^View reply · One-off change ·/)
  await see('Approved')
  await see(reply)
  await see(appointment)
  await expect(button('Cancel request')).toHaveCount(0)
  await click('View schedule')
  await expect(after).toBeVisible()
  await page.reload()
  await expect(after).toBeVisible()
  await expect(immediate).toHaveCount(0)
  await expect(before).toHaveCount(0)
  await expect(bookings).toHaveCount(6)
  // The original time and both replacements precede the five untouched bookings.
  assert.deepEqual((await bookings.allInnerTexts()).slice(1), timetable.slice(1), 'Another booking changed')
  record('Passed required reply, approval and persisted calendar change')
}

async function evaluateLesson({ page, main, button, click, nav, field, see, switchRole }) {
  // Move the browser clock past the rescheduled lesson. The saved demo data stays in place.
  await page.clock.setFixedTime(new Date('2026-12-13T12:36:00Z'))
  const openLesson = () => click('Open lesson · Quran circle · ' + moved)
  await switchRole('Teacher')
  await openLesson()
  await see(pupil)
  await click('Take attendance')
  await click('Late')
  await click('Save attendance')
  await see('Late · Draft')
  await click('Assess students')
  await click('Publish report · ' + pupil)
  await see('Enter at least one score or save a draft.')
  for (const [name, value] of Object.entries(scores)) await field(name).fill(value)
  await click('Add memorization')
  await field('To ayah').fill('3')
  await field('Notes for the family').fill(note)
  await click('Save draft · ' + pupil)
  await see('Published reports · 0/1')

  await switchRole(family)
  await see('Hello, Younes')
  await expect(main).not.toContainText(note)
  await nav('Reports')
  const priorGrade = main.getByText('Latest grade', { exact: true }).locator('..')
  await expect(priorGrade.getByText('93%', { exact: true })).toBeVisible()
  await expect(button(/^View report · /)).toHaveCount(3)
  await expect(button('View report · 10 Dec 2026 · 5:00 PM · Present · 93%')).toBeVisible()
  await expect(button(/^View report · 13 Dec 2026/)).toHaveCount(0)
  await nav('Schedule')
  await click('Past')
  await click('Today · ' + moved + ' · Past')
  await see('The report will appear when your teacher publishes it.')
  await expect(button('View lesson report')).toHaveCount(0)
  record('Passed attendance, incomplete report validation and family draft privacy')

  await switchRole('Teacher')
  await openLesson()
  await see('Late · Draft')
  await click('Resume assessment · ' + pupil)
  for (const [name, value] of Object.entries(scores)) await expect(field(name)).toHaveValue(value)
  await expect(field('Notes for the family')).toHaveValue(note)
  await click('Publish report · ' + pupil)
  await see('Published reports · 1/1')
  await click('Finish lesson')
  await page.waitForURL(/#today$/)

  await switchRole(family)
  await see(note)
  await nav('Reports')
  // The mixed assessment scales suppress the trend, while each report retains its grade.
  await expect(main.getByText('First grade', { exact: true })).toHaveCount(0)
  await expect(main.getByText('Latest grade', { exact: true })).toHaveCount(0)
  await expect(main.getByText('Point change', { exact: true })).toHaveCount(0)
  const average = main.getByText('Average grade for lessons attended', { exact: true }).locator('..')
  await expect(average.getByText('82.5%', { exact: true })).toBeVisible()
  const latest = 'View report · ' + appointment + ' · Late · 75%'
  await expect(button(/^View report · /)).toHaveCount(4)
  await expect(button(/^View report · /).first()).toHaveAttribute('aria-label', latest)
  await expect(button(latest).getByText('75%', { exact: true })).toBeVisible()
  await click(latest)
  const detail = main.getByTestId('lesson-report')
  for (const value of [pupil, appointment, 'Late', 'Quran circle · Ahmed El Khatib', '75%', note]) {
    await expect(detail.getByText(value, { exact: true })).toBeVisible()
  }
  for (const [subject, score] of Object.entries(scores)) {
    await expect(detail).toContainText(new RegExp(subject + '\\s*' + score + ' / 10'))
  }
  await see('Surah Al-Faatiha')
  await see('Verses 1–3')
  await page.goBack()
  await expect(button(latest)).toBeVisible()
  await page.reload()
  await click(latest)
  await see(note)
  record('Passed published report, scores, attendance, assignment, Back and reload')
}

async function switchStudents({ page, main, button, click, nav, see }) {
  await nav(/^Family account /)
  await click('Switch to ' + sibling)
  await see('Hello, Leila')
  await expect(main.getByTestId('lesson-payment-hold')).toContainText('Unpaid fees')
  await expect(button('Join lesson')).toHaveCount(0)
  await expect(main).not.toContainText(note)
  // Return through Family to Younes's report while Leila is still selected.
  await page.goBack()
  await expect(button('Switch to ' + pupil)).toBeVisible()
  await page.goBack()
  await see('Report unavailable for this student')
  await expect(main).not.toContainText(note)
  await click('View reports')
  await see(sibling)
  await page.reload()
  await see(sibling)
  await expect(button(/^View report · 13 Dec 2026/)).toHaveCount(0)
  await nav('My requests')
  await see('No requests recorded yet.')
  await expect(main).not.toContainText(reply)
  await nav('Schedule')
  await expect(button('Today · Sunday 13 December · 4:00 PM · Link paused')).toBeVisible()
  await expect(button(/ · Link paused$/)).toHaveCount(6)
  await click('Past')
  await expect(button('Thursday 10 December · 4:00 PM · Present')).toBeVisible()
  await expect(button(/^(?:Today · )?Sunday 13 December · 2:00 PM/)).toHaveCount(0)
  await nav(/^Family account /)
  await click('Switch to ' + pupil)
  await see(note)
  await nav('Schedule')
  await click('Past')
  await click('Today · ' + moved + ' · Late')
  await click('View lesson report')
  await see(note)
  record('Passed sibling separation in history, reports, requests and schedules')
}

async function acknowledge({ page, main, button, click, nav, field, see, switchRole }) {
  await switchRole('Coordinator')
  await nav('Messages')
  await click('New message')
  await field('Search by name or student code').fill(pupil)
  await main.getByRole('checkbox', { name: 'Family of Younes Tarek · 810201', exact: true }).click()
  await field('Message text').fill(notice)
  await main.getByRole('checkbox', { name: /^Require acknowledgement/ }).click()
  await click('3. Review message')
  await expect(page.getByText('Recipients · 1', { exact: true })).toBeVisible()
  await expect(page.getByText('Local demo only. Nobody will be contacted.')).toBeVisible()
  await button('Save in demo', page).click()
  await click('Awaiting acknowledgement')
  await see('Inbox · 1')
  await expect(main).toContainText(notice)

  await switchRole(family)
  await see('Acknowledgement required')
  await see(notice)
  await expect(button('Switch demo account', page)).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await button('العربية', page).click()
  await see('تأكيد القراءة مطلوب')
  await page.reload()
  await see('تأكيد القراءة مطلوب')
  await see(notice)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await click('قرأت الرسالة')
  await see('أهلًا يا يونس')
  await page.reload()
  await see('أهلًا يا يونس')
  await nav('المواعيد')
  await click('السابقة')
  await click(/^اليوم · الأحد،? 13 ديسمبر · 2:00 م · تأخّر$/)
  await click('عرض تقرير الحلقة')
  await see(note)
  await button('English', page).click()
  await page.setViewportSize({ width: 1280, height: 850 })
  await switchRole('Coordinator')
  await nav('Messages')
  await click('Sent by me')
  await see('Inbox · 1')
  await see('Acknowledged')
  await expect(main).toContainText(notice)
  await click('Awaiting acknowledgement')
  await see('Inbox · 0')
  record('Passed required notice, Arabic phone layout after reload and office read receipt')
}

async function run() {
  assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--snapshot'),
    'Usage: node tools/web/journeys.mjs [--snapshot]')
  const dist = join(process.argv.includes('--snapshot') ? scratch : root, 'dist')
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const bundle = html.match(/src="(?:\.\/)?_expo\/static\/js\/web\/(index-[a-f0-9]{32}\.js)\?v=[a-f0-9]{20}"/)?.[1]
  assert.ok(bundle, 'Expected the packaged Expo demo in ' + dist)
  record('Testing ' + bundle + ' in ' + dist)
  const browser = await openBrowser()
  try {
    const { page, errors, external } = await pageFor(browser, {
      dist, role: 'parent', lang: 'en', width: 1280, height: 850, time: '2026-12-12T07:00:00Z',
    })
    try {
      const ui = controls(page)
      for (const journey of [reschedule, evaluateLesson, switchStudents, acknowledge]) {
        await journey(ui)
        assert.deepEqual(errors, [], 'Unexpected browser or console errors')
        assert.deepEqual(external, [], 'Unexpected requests')
      }
    } catch (error) {
      const failure = join(scratch, 'failure-' + Date.now() + '.png')
      await shot(page, failure).then(() => record('Screenshot ' + failure), () => record('Screenshot unavailable'))
      if (errors.length || external.length) record(JSON.stringify({ errors, external }))
      record(await page.locator('body').ariaSnapshot().catch(() => 'Page unavailable'))
      throw error
    }
  } finally {
    await browser.close()
  }
  record('Demo journeys passed with no browser errors or unexpected requests')
}

await run().catch(error => {
  record(error.stack || String(error))
  process.exitCode = 1
})

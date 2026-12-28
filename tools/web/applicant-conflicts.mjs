// A family has requested Mariam's Sunday alternative. Use only the packaged demo.
import assert from 'node:assert/strict'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { openBrowser, pageFor, inspect, settle } = await import('./harness.mjs')
const { expect } = await import('@playwright/test')

async function review(browser, lang, width) {
  const { page, errors, external } = await pageFor(browser, {
    role: 'coordinator', lang, width, height: 700, time: '2026-12-23T10:05:00Z',
  })
  const t = (ar, en) => lang === 'ar' ? ar : en
  const main = page.getByRole('main')
  const button = name => main.getByRole('button', { name, exact: true })
  const field = name => main.getByRole('textbox', { name, exact: true })
  const see = (text, scope = main) => expect(scope.getByText(text, { exact: true })).toBeVisible()
  const teacher = t('مريم حمدي', 'Mariam Hamdi')
  const pupil = t('نور مصطفى', 'Nour Mostafa')
  const date = t('الأحد، 27 ديسمبر', 'Sunday 27 December')
  const time = t('8:30 م', '8:30 PM')
  const slot = date + ' · ' + time
  const reviewRequest = button(t('مراجعة الطلب', 'Review request') + ' · ' + slot)
  const discard = button(t('فتح الطلب دون حفظ', 'Open without saving'))
  const code = field(t('رمز الطالب الجديد', 'New student code'))
  const notes = field(t('نتيجة التواصل والملاحظات', 'Contact outcome and notes'))

  async function checkWidth() {
    await settle(page)
    const layout = await inspect(page)
    assert.deepEqual(layout.overflow, [])
    assert.ok(layout.document <= width + 1)
  }
  try {
    await button(t('مراجعة التسجيل', 'Review application')).click()
    await see('سارة كريم')
    await button(t('مراجعة القبول والمواعيد', 'Review admission and times')).click()
    await button(teacher).click()
    // Wednesday is open at exactly the same time. Check each date's own card.
    const card = day => main.getByText(day, { exact: true }).locator('..')
    const wednesday = card(t('الأربعاء، 23 ديسمبر', 'Wednesday 23 December'))
    await see(t('بديل متاح', 'Open alternative') + ' · ' + time, wednesday)
    await expect(wednesday.getByRole('button')).toHaveCount(0)
    const sunday = card(date)
    await see(t('بديل مقترح', 'Possible alternative') + ' · ' + time, sunday)
    await see(t('طلب أسرة قيد المراجعة. لم يُحجز الموعد.', 'Pending family request. No reservation yet.'), sunday)
    await expect(sunday).not.toContainText(t('بديل متاح', 'Open alternative'))
    await expect(main).not.toContainText(/نور مصطفى|Nour Mostafa|يتعارض موعد الحلقة مع تدريب المدرسة/)
    await expect(reviewRequest).toBeVisible()
    await checkWidth()

    await code.fill('810299')
    await notes.fill('Draft for Sara')
    await reviewRequest.click()
    await see(t('ستفقد تعديلات التسجيل غير المحفوظة. هل تفتح الطلب؟',
      'Opening this request will discard unsaved application edits. Continue?'))
    await expect(discard).toBeVisible()
    await checkWidth()
    await button(t('البقاء هنا', 'Stay here')).click()
    await expect(discard).toHaveCount(0)
    await expect(code).toHaveValue('810299')
    await expect(notes).toHaveValue('Draft for Sara')
    await see(t('مواعيد', 'Availability') + ' · ' + teacher)

    await reviewRequest.click()
    await discard.click()
    await see(t('١. مراجعة الطلب · تغيير موعد', '1. Review request · Reschedule'))
    await see(pupil)
    await see(teacher)
    await see(slot)
    await see('يتعارض موعد الحلقة مع تدريب المدرسة.')
    await expect(field(t('الرد الذي يظهر للأسرة', 'Reply visible to the family'))).toHaveValue('')
    await checkWidth()
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    console.log('PASS', lang, width, teacher, slot, '→', pupil)
  } catch (error) {
    console.error(lang, width, errors, external, await main.ariaSnapshot())
    throw error
  } finally {
    await page.close()
  }
}

const browser = await openBrowser()
try {
  for (const width of [320, 390]) {
    for (const lang of ['ar', 'en']) await review(browser, lang, width)
  }
} finally {
  await browser.close()
}

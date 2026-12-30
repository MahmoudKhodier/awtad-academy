const test = require('node:test')
const assert = require('node:assert/strict')
require('node:module').registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return next('react-native-web', ctx)
    if (ctx.parentURL?.includes('/react-native-svg/') && ['./ReactNativeSVG', './elements', '../elements'].includes(specifier))
      return next(specifier + '.web.js', ctx)
    return next(specifier, ctx)
  },
})
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { Language } = require('../ui/index.tsx')
const { TeacherScreen } = require('./index.tsx')
const { emptyAcademy } = require('../core/seed.ts')
const { today, plusDays } = require('../core/time.ts')

// Today hides a class once it ends, so hold the clock at 10:00 in Cairo, before the 12:00 lesson.
test.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-21T08:00:00Z') })

const actor = { id: 't', role: 'teacher', name: 'Demo', studentIds: ['s1', 's2'] }
const lesson = { id: 'l', teacherId: actor.id, studentIds: actor.studentIds, title: 'حلقة', titleEn: 'Class',
  date: today(), time: '12:00', duration: 30, status: 'scheduled', activity: 'online' }
const student = { id: 's1', name: 'الأول', nameEn: 'First', teacherId: 't', code: 'A', branch: '', level: '', email: '' }
const students = [student, { ...student, id: 's2', name: 'الثاني', nameEn: 'Second', code: 'B' }]
const ticket = { id: 'request', kind: 'excuse', studentId: 's1', lessonId: 'l', status: 'pending',
  message: 'PRIVATE FAMILY TEXT', submittedBy: 'PRIVATE GUARDIAN', response: 'PRIVATE REPLY', createdAt: '2026-11-20T10:00:00Z' }
const report = { id: 'r', studentId: 's1', lessonId: 'l', teacherId: 't', attendance: 'late', published: false,
  notes: '', memorization: 0, revision: 0, tajweed: 0, behavior: 0, createdAt: ticket.createdAt }
const data = { ...emptyAcademy(), students, lessons: [lesson], tickets: [ticket] }

for (const lang of ['ar', 'en']) {
  const t = (ar, en) => lang === 'ar' ? ar : en
  const pending = t('اعتذار قيد المراجعة', 'Excuse under review')
  const approved = t('عذر معتمد', 'Approved excuse')
  const pupil = t(student.name, student.nameEn)
  const prompt = t('حدّد الحضور قبل حفظ التقييم.', 'Choose attendance before saving the assessment.')
  function render(name, overrides = {}, sub = 's1', who = actor) {
    const props = { actor: who, lang, t, demo: true, busy: false, route: { name, id: 'l', sub }, data: { ...data, ...overrides } }
    const html = renderToStaticMarkup(React.createElement(Language.Provider, { value: lang },
      React.createElement(TeacherScreen, props)))
    assert.doesNotMatch(html, /PRIVATE|undefined|NaN/)
    return html
  }
  const selected = html => (html.match(/<button[^>]+>/g) || []).filter(tag => tag.includes('aria-pressed="true"'))

  test(lang + ' · the lesson, schedule, today and tomorrow identify the correct student', () => {
    for (const route of ['today', 'schedule', 'lesson', 'attendance', 'evaluate']) {
      const html = render(route)
      assert.ok(html.includes('aria-label="' + pending + ' · ' + pupil + '"'), route)
      assert.ok(html.includes('>' + pending + (['today', 'schedule'].includes(route) ? ' · ' + pupil : '') + '<'), route)
      assert.ok(!html.includes(approved), route)
    }
    const tomorrow = { ...lesson, id: 'tomorrow', date: plusDays(lesson.date, 1) }
    const home = render('today', { lessons: [lesson, tomorrow], tickets: [{ ...ticket, lessonId: tomorrow.id }] })
    assert.ok(home.includes('>' + pending + ' · ' + pupil + '<'))
    assert.ok(!render('evaluate', {}, 's2').includes(pending))
  })

  test(lang + ' · pending attendance needs an individual choice and preserves existing marks', () => {
    const roster = render('attendance')
    const summary = t('اعتذارات الأسر', 'Family excuses') + ' · 1'
    const bulk = t('سجّل الباقين حاضرين', 'Mark remaining present') + ' (1)'
    assert.ok(roster.includes(summary) && roster.indexOf(summary) < roster.indexOf(bulk))
    assert.ok(roster.indexOf(pending + ' · ' + pupil) < roster.indexOf(bulk))
    assert.ok(roster.includes(t('تم التسجيل', 'Recorded') + ' · 0/2'))
    assert.ok(roster.includes(bulk))
    assert.deepEqual(selected(roster), [])
    const fresh = render('evaluate')
    assert.ok(fresh.includes(prompt))
    assert.deepEqual(selected(fresh), [])
    for (const published of [false, true]) {
      const saved = render('evaluate', { evaluations: [{ ...report, published }] })
      assert.ok(!saved.includes(prompt))
      assert.ok(saved.includes(pending))
      assert.ok(selected(saved).some(tag => tag.includes('aria-label="' + t('متأخر', 'Late') + '"')))
    }
  })

  test(lang + ' · opening a paused seat directly requires its own mark and keeps an approved excuse or saved mark', () => {
    const held = { ...actor, onlineHolds: [{ studentId: 's1', lessonId: 'old', pending: false }] }
    const assessment = options => render('evaluate', { tickets: [], ...options }, 's1', held)
    const fresh = assessment()
    assert.ok(fresh.includes(t('الرابط موقوف للغياب. راجع الإدارة.', 'Online access paused. Check with the office.')))
    assert.ok(fresh.includes(prompt))
    assert.deepEqual(selected(fresh), [])
    assert.ok(selected(assessment({ tickets: [{ ...ticket, status: 'approved' }] }))
      .some(tag => tag.includes('aria-label="' + t('بعذر', 'Excused') + '"')))
    assert.ok(selected(assessment({ evaluations: [report] }))
      .some(tag => tag.includes('aria-label="' + t('متأخر', 'Late') + '"')))
    assert.ok(!render('evaluate', { tickets: [] }, 's2', held).includes(prompt))
    assert.ok(!assessment({ lessons: [{ ...lesson, activity: 'onsite' }] }).includes(prompt))
  })

  test(lang + ' · family excuses count visible seats once and show an explicit empty state before marking everyone', () => {
    const none = t('لا توجد اعتذارات مسجّلة من الأسر', 'No absences reported by families')
    const closed = [{ ...ticket, status: 'rejected' }, { ...ticket, id: 'other', lessonId: 'unassigned' },
      { ...ticket, id: 'wrong-student', studentId: 'elsewhere' }, { ...ticket, id: 'cancelled', status: 'cancelled' }]
    for (const route of ['today', 'lesson', 'attendance']) {
      const clean = render(route, { tickets: closed })
      assert.ok(clean.includes(none))
      if (route === 'attendance') {
        const bulk = t('سجّل الباقين حاضرين', 'Mark remaining present') + ' (2)'
        assert.ok(clean.indexOf(none) < clean.indexOf(bulk))
      }
      const withApproval = render(route, { tickets: [...closed, ticket, { ...ticket, id: 'second', status: 'approved' }] })
      assert.ok(withApproval.includes(t('اعتذارات الأسر', 'Family excuses') + ' · 1'))
      assert.ok(withApproval.includes(approved + ' · ' + pupil))
      assert.ok(!withApproval.includes(none) && !withApproval.includes(pending))
    }
  })

  test(lang + ' · only approval prefills excused, and rejection or withdrawal removes the notice', () => {
    for (const route of ['attendance', 'evaluate']) {
      const html = render(route, { tickets: [{ ...ticket, status: 'approved' }] })
      assert.ok(html.includes(approved))
      assert.ok(!html.includes(pending))
      assert.ok(selected(html).some(tag => tag.includes('aria-label="' + t('بعذر', 'Excused') + '"')))
      for (const status of ['cancelled', 'rejected']) {
        const closed = render(route, { tickets: [{ ...ticket, status }] })
        assert.ok(!closed.includes(pending) && !closed.includes(approved) && !closed.includes(prompt))
      }
    }
  })
}

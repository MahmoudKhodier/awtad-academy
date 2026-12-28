const test = require('node:test')
const assert = require('node:assert/strict')
require('node:module').registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return next('react-native-web', ctx)
    if (ctx.parentURL?.includes('/react-native-svg/') && ['./ReactNativeSVG', './elements', '../elements'].includes(specifier))
      return next(specifier + '.web.js', ctx)
    return next(specifier, ctx)
  }
})
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { Language } = require('../ui/index.tsx')
const { TeacherScreen } = require('../teacher/index.tsx')
const { Postponements } = require('./index.tsx')
const { plusDays, today } = require('../core/time.ts')
const { replacementChanges, followUp } = require('./model.ts')
const { emptyAcademy } = require('../core/seed.ts')
const teacher = { role: 'teacher', id: 't', name: 'Tutor', studentIds: ['a', 'b'] }
const office = { role: 'coordinator', id: 'c', name: 'Coordinator', studentIds: teacher.studentIds }
const students = teacher.studentIds.map(id => ({ id, name: 'طالب ' + id, nameEn: 'Test ' + id, code: id,
  activity: 'online', level: '', branch: id, email: '', teacherId: 't' }))
const lesson = { id: 'l', date: plusDays(today(), 1), time: '09:30', duration: 45, teacherId: 't',
  studentIds: teacher.studentIds, status: 'scheduled', title: 'حلقة', titleEn: 'Group', activity: 'online' }
const original = { ...lesson, date: today() }
const makeup = { ...lesson, id: 'make', date: plusDays(today(), 2), studentIds: ['a'] }
const change = replacementChanges('postpone', original, lesson, 'Private reason', true)[1].record
const make = replacementChanges('makeup', lesson, makeup, 'Private makeup', false)[1].record
const data = { ...emptyAcademy(), students, lessons: [lesson, makeup],
  people: [teacher, office].map(({ id, role, name }) => ({ id, name, role, active: true, nameEn: '' })),
  entries: [change, followUp(make, 'tomorrow', office)] }

for (const lang of ['ar', 'en']) {
  const t = (ar, en) => lang === 'ar' ? ar : en
  const render = (screen, actor, route, overrides = {}) => renderToStaticMarkup(
    React.createElement(Language.Provider, { value: lang },
      React.createElement(screen, { t, lang, actor, route, data, busy: false, demo: true, ...overrides })))
  test(lang + ' · teacher can postpone tomorrow directly, keep reasons private and inspect linked makeups', () => {
    const home = render(TeacherScreen, teacher, { name: 'today' })
    assert.ok(home.includes(t('حصص الغد · تأجيل مسبق', 'Tomorrow · Postpone in advance')))
    assert.ok(home.includes(t('تأجيل الحصة', 'Postpone lesson')))
    assert.ok(!home.includes('Private reason'))
    for (const sub of ['postpone', 'makeup']) {
      const editor = render(TeacherScreen, teacher, { name: 'createSession', id: 'l', sub })
      assert.ok(editor.includes(t('السبب (لك وللإدارة فقط)', 'Reason (only you and the office can see this)')))
      assert.equal(editor.includes(t('تأجيل اضطراري', 'Emergency postponement')), sub === 'postpone')
      assert.equal(editor.includes(t('إزالة من الحصة', 'Remove from lesson')), sub === 'makeup')
    }
    const history = render(TeacherScreen, teacher, { name: 'lesson', id: 'l' })
    assert.match(history, /Private reason/)
    assert.ok(history.includes(t('فتح التعويض', 'Open makeup')))
    assert.ok(render(TeacherScreen, teacher, { name: 'lesson', id: 'make' }).includes(t('فتح الحصة الأصلية', 'Open original lesson')))
    const partial = render(TeacherScreen, { ...teacher, studentIds: ['a'] }, { name: 'lesson', id: 'make' })
    assert.doesNotMatch(partial, /Private makeup|Private reason/)
  })
  test(lang + ' · explicit bulk action excludes held and excused students and leaves absence selectable', () => {
    const actor = { ...teacher, onlineHolds: [{ studentId: 'a', pending: false, lessonId: '' }] }
    const route = { name: 'attendance', id: 'l' }
    const attendance = render(TeacherScreen, actor, route)
    const label = t('سجّل الباقين حاضرين', 'Mark remaining present')
    assert.ok(attendance.includes('aria-label="' + label + ' (1)"'))
    assert.ok(attendance.includes(t('تم التسجيل', 'Recorded') + ' · 0/2'))
    assert.ok(attendance.includes('aria-label="' + t('غائب', 'Absent') + '"'))
    const excused = render(TeacherScreen, actor, route, { data: { ...data,
      tickets: [{ kind: 'excuse', status: 'approved', lessonId: 'l', studentId: 'b' }] } })
    assert.ok(!excused.includes(label))
    assert.ok(excused.includes(t('عذر معتمد', 'Approved excuse')))
  })
  test(lang + ' · office has real follow-ups, distinct completion state and full group scoping', () => {
    const route = { name: 'requests', sub: 'postponements' }
    const html = render(Postponements, office, route)
    assert.match(html, /Private reason/)
    assert.match(html, /Private makeup/)
    for (const label of [t('ابدأ هنا', 'Start here'), t('متابعة غدًا', 'Follow up tomorrow'),
      t('تسجيل المراجعة', 'Mark reviewed'), t('للمتابعة غدًا', 'Due tomorrow'), t('مجدولة', 'Scheduled')])
      assert.ok(html.includes(label), label)
    for (const actor of [{ ...office, branchScope: 'a' }, { ...teacher, role: 'parent' }, teacher])
      assert.doesNotMatch(render(Postponements, actor, route), /Private reason|Private makeup/)
  })
}

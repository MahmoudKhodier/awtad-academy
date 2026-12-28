// Run in an isolated Node test process. Resolve the same web entry points as Expo.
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
const { TeacherScreen } = require('./index.tsx')
const { today, dayLabel, plusDays } = require('../core/time.ts')
const { lessonStart, lessonEnd } = require('../core/lessonTime.ts')
const { matches, passageLabel, TeacherContext } = require('./shared.tsx')
const { teacherScope } = require('./workspace.ts')
const { PlanEditor } = require('./Students.tsx')
const date = today()
const actor = { id: 't', role: 'teacher', name: 'Demo', studentIds: ['student', 'stu2'] }
const student = { id: 'student', teacherId: 't', activity: 'online', name: 'اختبار', nameEn: 'Sample Student',
  code: 'CODE', branch: '', level: '', email: '' }
const lesson = { id: 'lesson', teacherId: 't', title: 'حلقة تجريبية', titleEn: 'Sample Class', date,
  time: '12:00', duration: 30, studentIds: actor.studentIds, activity: 'online', status: 'scheduled',
  meetingUrl: 'https://meet.google.com/demo' }
const report = { id: 'report', teacherId: 't', lessonId: 'lesson', studentId: 'student', attendance: 'present',
  memorization: 9, revision: 6, tajweed: 7, behavior: 8, createdAt: new Date().toISOString(), published: true,
  notes: 'demo', assignment: { surah: 2, from: 1, to: 4 }, marks: [{ surah: 1, ayah: 2, word: 1, status: 'practice' }] }
const data = {
  revision: 1, students: [student, { ...student, id: 'stu2', name: 'طالب آخر', nameEn: 'Second Student', activity: 'onsite' },
    { ...student, id: 'private', teacherId: 'other', name: 'SECRET', nameEn: 'SECRET' }],
  lessons: [lesson], evaluations: [report], people: [],
  plan: [{ id: 'plan', studentId: 'student', date, kind: 'memorize', passage: report.assignment, done: false }],
  progress: [], notices: [], tickets: [], subscriptions: [], entries: [], work: [],
}
const routes = [
  ['today'], ['schedule'], ['lesson', 'lesson'], ['attendance', 'lesson'],
  ['evaluate', 'lesson', 'student'], ['evaluate', 'lesson', 'stu2'], ['reports'], ['reports', null, 'daily'],
  ['reports', null, 'recent'], ['report', 'report'], ['roster'], ['student', 'student'],
  ['student', 'student', 'notice'], ['student', 'student', 'lessons'], ['student', 'student', 'plan'],
  ['createSession'], ['createSession', 'lesson'], ['createSession', 'lesson', 'makeup'],
  ['createSession', null, 'extra'], ['createSession', null, 'postpone'], ['createSession', null, 'student:student'],
]

test('Arabic and English partial words, tashkeel and digit variants match', () => {
  assert.ok(matches('احم 12', 'أَحْمَد', '١٢٣'))
  assert.ok(matches('student sam', 'Sample Student'))
  assert.ok(!matches('wrong sam', 'Sample Student'))
})

for (const lang of ['ar', 'en']) {
  const t = (ar, en) => lang === 'ar' ? ar : en
  const pupil = t(student.name, student.nameEn)
  const other = t(data.students[1].name, data.students[1].nameEn)
  const draft = { ...report, published: false, notes: ' ', assignment: undefined, marks: [],
    memorization: 0, revision: 0, tajweed: 0, behavior: 0 }
  function render([name, id, sub], overrides = {}) {
    const props = { actor, data, route: { name, id, sub }, lang, t, demo: true, busy: false, ...overrides }
    return renderToStaticMarkup(React.createElement(Language.Provider, { value: lang },
      React.createElement(TeacherScreen, props)))
  }
  test(lang + ' · all teacher route views render using the shared UI', () => {
    for (const route of routes) {
      const html = render(route)
      assert.ok(html.length > 300, String(route))
      assert.doesNotMatch(html, /SECRET|undefined|NaN|Page unavailable|الصفحة غير متاحة/, String(route))
    }
    assert.ok(render(['today']).includes(t('تسجيل الحضور', 'Take attendance')))
    assert.ok(render(['report', 'report']).includes(t('يحتاج تدريبًا', 'Needs practice')))
    assert.ok(render(['student', 'student', 'notice']).includes(t('معاينة الإشعار', 'Preview notice')))
  })
  test(lang + ' · attendance keeps both rows editable and explains why saving is disabled', () => {
    const html = render(['attendance', lesson.id], { data: { ...data, evaluations: [draft] } })
    assert.ok(html.includes(t('تم التسجيل', 'Recorded') + ' · 1/2'))
    for (const name of [pupil, other]) assert.ok(html.includes(t('الحضور', 'Attendance') + ' · ' + name))
    assert.equal(html.split('aria-label="' + t('متأخر', 'Late') + '"').length - 1, 2)
    assert.ok(html.includes(t('حدّد حالة كل طالب قبل الحفظ.', 'Mark attendance for every student before saving.')))
    const save = html.match(/<button[^>]+>/g).find(tag => tag.includes('aria-label="' + t('حفظ الحضور', 'Save attendance') + '"'))
    assert.match(save, /aria-disabled="true"/)
  })
  test(lang + ' · publish and both draft options identify the current pupil before showing the next one', () => {
    const html = render(['evaluate', lesson.id, student.id], { data: { ...data, evaluations: [draft] } })
    const next = t('التالي بعد النشر · ', 'Next after publishing · ') + other
    for (const label of [t('نشر التقرير', 'Publish report') + ' · ' + pupil, t('حفظ مسودة ل', 'Save draft · ') + pupil,
      t('حفظ مسودة ل' + pupil + ' ثم التالي', 'Save draft for ' + pupil + ' and continue')]) {
      assert.ok(html.includes('aria-label="' + label + '"'))
      assert.ok(html.includes('>' + label + '<') && html.indexOf(label) < html.indexOf(next))
    }
    assert.ok(render(['evaluate', lesson.id, student.id]).includes(t('نشر التعديلات', 'Publish changes') + ' · ' + pupil))
  })
  test(lang + ' · attendance-only drafts do not hide partial assessments or count legacy football fields', () => {
    const status = (fields, activity = 'online') => render(['lesson', lesson.id], {
      data: { ...data, lessons: [{ ...lesson, activity }], evaluations: [{ ...draft, ...fields }] },
    })
    const attendance = t('حضور فقط', 'Attendance only')
    const started = t('تقييم قيد الإعداد', 'Assessment in progress')
    assert.ok(status({}).includes(attendance))
    for (const fields of [{ notes: 'Feedback' }, { memorization: 9 }, { marks: report.marks },
      { assignment: report.assignment }, { review: report.assignment }]) assert.ok(status(fields).includes(started))
    assert.ok(status({ ...report, published: false, notes: '' }, 'football').includes(attendance))
    assert.ok(status({ football: { skill: 0 } }, 'football').includes(started))
    assert.ok(status({ notes: 'Coach feedback' }, 'football').includes(started))
    assert.ok(!status({ published: true, notes: 'Done' }).includes(started))
  })
  test(lang + ' · resume identifies the saved assessment even when the first pupil has attendance only', context => {
    context.mock.timers.enable({ apis: ['Date'], now: lessonStart(lesson) })
    const second = { ...draft, id: 'r2', studentId: 'stu2' }
    const assess = t('تقييم الطلاب', 'Assess students')
    const resume = t('متابعة تقييم ', 'Resume assessment · ')
    const count = t('مسودات التقييم', 'Assessment drafts') + ' · '
    const mixed = render(['reports'], { data: { ...data, evaluations: [draft, { ...second, quran: { commitment: 0 } }] } })
    assert.ok(mixed.includes(count + '1'))
    assert.ok(mixed.includes(t('حضور فقط', 'Attendance only') + ' · 1'))
    assert.ok(mixed.includes(t('تقارير منشورة', 'Published reports') + ' · 0'))
    for (const route of [['today'], ['lesson', lesson.id]]) {
      const show = evaluations => render(route, { data: { ...data, evaluations } })
      const attendance = show([draft, second])
      assert.ok(attendance.includes('aria-label="' + assess + '"'))
      assert.ok(!attendance.includes(count) && !attendance.includes(resume))
      const started = show([draft, { ...second, quran: { commitment: 0 } }])
      assert.ok(started.includes('aria-label="' + resume + other + '"'))
      assert.ok(started.includes(count + '1') && !started.includes(resume + pupil))
      const multiple = show([{ ...draft, notes: 'Saved' }, { ...second, notes: 'Saved' }])
      assert.ok(multiple.includes(count + '2'))
      assert.ok(multiple.includes(t('متابعة التقييمات', 'Resume assessments')))
      const published = show([report, second])
      assert.ok(!published.includes(count) && published.includes('1/2'))
    }
  })
  test(lang + ' · future attendance is neutral, the roster drops ended lessons, and tomorrow appears once', context => {
    context.mock.timers.enable({ apis: ['Date'], now: lessonStart(lesson) - 1 })
    const current = { data: { ...data, evaluations: [] } }
    for (const route of [['today'], ['attendance', lesson.id], ['lesson', lesson.id]]) {
      assert.ok(render(route, current).includes(t('لم تبدأ بعد', 'Not started')))
    }
    assert.ok(render(['roster'], current).includes(t('الحصة القادمة', 'Next lesson')))
    context.mock.timers.setTime(lessonStart(lesson))
    assert.ok(render(['roster'], current).includes(t('الحصة جارية', 'In progress')))
    context.mock.timers.setTime(lessonEnd(lesson))
    assert.ok(render(['roster'], current).includes(t('لا توجد حصة قادمة', 'No upcoming lesson')))
    const tomorrow = { ...lesson, date: plusDays(lesson.date, 1) }
    const home = render(['today'], { data: { ...data, lessons: [tomorrow], evaluations: [] } })
    assert.equal(home.split('aria-label="' + t('فتح الحصة', 'Open lesson') + ' · ').length - 1, 1)
    assert.equal(home.split('aria-label="' + t('تأجيل الحصة', 'Postpone lesson') + ' · ').length - 1, 1)
    assert.ok(!home.includes(t('تسجيل الحضور', 'Take attendance')))
  })
  test(lang + ' · the roster keeps the code, level, distinct branch and named profile action alongside one delivery mode', () => {
    for (const branch of ['أونلاين', 'أون لاين', 'عن بُعد', 'Online', 'Online North']) {
      const member = { ...student, level: 'Level 1', branch }
      const html = render(['roster'], { data: { ...data, students: [member] } })
      const text = html.replace(/<[^>]+>/g, '\n')
      const mode = t('عن بُعد', 'Online')
      assert.ok(text.includes(student.code) && text.includes(mode + ' · Level 1'))
      assert.equal(text.includes('Level 1 · ' + branch), branch === 'Online North')
      const action = t('ملف الطالب', 'Student profile')
      const label = [action, pupil, member.code].join(' · ')
      assert.ok(text.includes(action))
      assert.equal(html.match(/<button[^>]+>/g).filter(tag => tag.includes('aria-label="' + label + '"')).length, 1, label)
    }
  })
  test(lang + ' · an upcoming group shares one date and keeps attendance counts, drafts and date changes visible', context => {
    context.mock.timers.enable({ apis: ['Date'], now: lessonStart(lesson) - 1 })
    const second = { ...lesson, id: 'second', time: '13:00' }
    const last = { ...lesson, id: 'last', time: '14:00' }
    const lessons = [lesson, second, last]
    const text = (evaluations = [], rows = lessons) => render(['today'], {
      data: { ...data, lessons: rows, evaluations },
    }).replace(/<[^>]+>/g, '\n')
    const phase = t('لم تبدأ بعد', 'Not started')
    const missing = t('لم يُسجَّل حضورهم · 2', '2 unmarked')
    const home = text()
    assert.equal(home.split(dayLabel(lesson.date, lang)).length - 1, 1)
    assert.equal(home.split(phase).length - 1, 1)
    assert.ok(home.includes(t('الحصص القادمة', 'Up next') + ' · 2') && !home.includes(missing))
    assert.equal(home.split(t('فتح الحصة', 'Open lesson')).length - 1, 3)
    const saved = text([{ ...draft, lessonId: second.id, notes: 'Saved' }])
    assert.ok(saved.includes(t('مسودات التقييم', 'Assessment drafts') + ' · 1'))
    const old = { ...lesson, id: 'older', date: plusDays(lesson.date, -1) }
    const mixedDays = text([], [old, ...lessons])
    for (const day of [old.date, lesson.date]) assert.equal(mixedDays.split(dayLabel(day, lang)).length - 1, 1)
    context.mock.timers.setTime(lessonStart(second))
    const due = text()
    assert.equal(due.split(missing).length - 1, 2)
    assert.equal(due.split(phase).length - 1, 1)
  })
  test(lang + ' · task review pairs the pupil with the passage and day at Save', () => {
    const item = data.plan[0]
    const value = { t, lang, scope: teacherScope(data, actor) }
    const html = renderToStaticMarkup(React.createElement(Language.Provider, { value: lang },
      React.createElement(TeacherContext.Provider, { value }, React.createElement(PlanEditor, { student, item }))))
    const review = html.slice(html.indexOf(pupil))
    assert.ok(review.includes(passageLabel(item.passage, t) + ' · ' + dayLabel(item.date, lang)))
    assert.ok(review.includes('aria-label="' + t('حفظ المهمة', 'Save task') + ' · ' + pupil + '"'))
  })
  test(lang + ' · plan shortcuts and grade totals follow publication status, course and student access', () => {
    const route = ['report', report.id]
    const plan = [...route, 'plan-assignment']
    const task = t('إضافة الحفظ للخطة', 'Plan memorization')
    const details = options => render(route, { data: { ...data, ...options } })
    const unavailable = t('الصفحة غير متاحة', 'Page unavailable')
    assert.ok(details().includes('75%') && details().includes(task))
    assert.ok(render(plan).includes(t('حفظ المهمة', 'Save task') + ' · ' + pupil))
    assert.ok(render([...route, 'plan-review']).includes(unavailable))
    const imported = details({ evaluations: [{ ...draft, published: true, quran: {}, schoolPercent: 92.75 }] })
    assert.ok(imported.includes('92.75%') && imported.includes(t('نسبة الأكاديمية المسجّلة', 'Recorded academy percentage')))
    assert.ok(details({ evaluations: [{ ...draft, published: true, quran: { manners: 0 } }] }).includes('>0%<'))
    for (const option of [
      { evaluations: [{ ...report, published: false }] },
      { lessons: [{ ...lesson, status: 'cancelled' }] },
      { lessons: [{ ...lesson, activity: 'football' }] },
      { students: [{ ...student, activity: 'football' }, data.students[1]] },
      { evaluations: [{ ...report, teacherId: 'someone-else' }] },
    ]) {
      assert.ok(!details(option).includes(task))
      assert.ok(render(plan, { data: { ...data, ...option } }).includes(unavailable))
    }
  })
  test(lang + ' · upcoming schedule and pupil lessons use the Cairo end across midnight', context => {
    const overnight = { ...lesson, time: '23:30', duration: 120 }
    const later = { ...lesson, id: 'later', date: plusDays(date, 1), title: 'لاحقة', titleEn: 'Later' }
    const group = { data: { ...data, lessons: [overnight, later] } }
    const current = t(lesson.title, lesson.titleEn)
    const following = t(later.title, later.titleEn)
    context.mock.timers.enable({ apis: ['Date'], now: lessonEnd(overnight) - 1 })
    assert.ok(render(['schedule'], group).includes(current))
    context.mock.timers.setTime(lessonEnd(overnight))
    assert.ok(!render(['schedule'], group).includes(current))
    const profile = render(['student', student.id, 'lessons'], group)
    assert.ok(profile.includes(following) && profile.indexOf(following) < profile.indexOf(current))
  })
  test(lang + ' · denied, unknown and cancelled routes cannot render edit forms', () => {
    for (const route of [['student', 'private'], ['evaluate', 'lesson', 'private'], ['report', 'missing'],
      ['createSession', 'unowned']]) {
      const html = render(route)
      assert.ok(html.includes(t('الصفحة غير متاحة', 'Page unavailable')), String(route))
      assert.doesNotMatch(html, /SECRET|<input/)
    }
    const cancelled = { ...data, lessons: [{ ...lesson, status: 'cancelled' }] }
    for (const route of [['evaluate', 'lesson', 'student'], ['attendance', 'lesson']]) {
      assert.ok(render(route, { data: cancelled }).includes(t('الصفحة غير متاحة', 'Page unavailable')))
    }
    assert.ok(render(['roster'], { actor: { ...actor, role: 'parent' } })
      .includes(t('هذه الصفحة للمعلمين فقط', 'Teacher access only')))
  })
}

test('demo teacher opens on the first action and sees only assigned students', () => {
  const { createSeed, demoActor } = require('../core/seed.ts')
  const data = createSeed()
  const actor = demoActor('teacher', data)
  const t = (_, en) => en
  const render = name => renderToStaticMarkup(React.createElement(Language.Provider, { value: 'en' },
    React.createElement(TeacherScreen, { actor, data, t, lang: 'en', route: { name }, demo: true, busy: false })))
  const home = render('today')
  const firstLesson = home.indexOf('Reading foundations')
  const attendance = home.indexOf('aria-label="Take attendance"')
  assert.ok(firstLesson >= 0 && attendance > firstLesson && attendance < home.indexOf('Up next'))
  assert.ok(home.includes('Selim Tarek, Omar Seif'))
  const roster = render('roster')
  for (const student of data.students) assert.equal(roster.includes(student.code), actor.studentIds.includes(student.id))
})

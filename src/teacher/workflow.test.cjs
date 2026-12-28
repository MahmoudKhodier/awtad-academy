// Exercise real React state and shared field/button handlers with inert 320px native primitives.
const test = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const { createRoot } = require('react-dom/client')
const { emptyAcademy } = require('../core/seed.ts')
const { noQuranScores } = require('../core/assessment.ts')
const { plusDays, today } = require('../core/time.ts')

const student = { id: 's1', name: 'طالب', nameEn: 'Pupil', code: '00-A1', teacherId: 't', activity: 'online',
  branch: '', level: '', email: '' }
const lesson = { id: 'l', title: 'حلقة', titleEn: 'Lesson', date: '2026-12-01', time: '09:00', duration: 30,
  status: 'scheduled', teacherId: 't', activity: 'online', studentIds: ['s1'] }
const report = { id: 'r', teacherId: 't', lessonId: 'l', studentId: 's1', attendance: 'present', published: false,
  ...noQuranScores, notes: 'Family feedback', createdAt: '2026-12-01T12:00:00Z' }
const evaluate = { name: 'evaluate', id: 'l', sub: 's1' }

test('teacher phone interactions', async suite => {
  const controls = new Set()
  function Control(props) {
    React.useLayoutEffect(() => { controls.add(props); return () => controls.delete(props) }, [props])
    return props.children ?? null
  }
  function replace(name, exports) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports }
    suite.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  replace('react-native', { View: Control, Pressable: Control, TextInput: Control, Platform: { OS: 'web' },
    Text: ({ children }) => React.createElement(Control, { text: React.Children.toArray(children).join('') }),
    useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1 }) })
  replace('lucide-react-native', new Proxy({}, { get: () => () => null }))
  replace('react-native-svg', {})
  const { TeacherScreen } = require('./index.tsx')
  const { Language } = require('../ui/index.tsx')
  global.window = { HTMLIFrameElement: class {} }
  global.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument: { nodeType: 9, addEventListener() {} } })
  suite.after(async () => {
    await React.act(async () => root.unmount())
    delete global.window
    delete global.IS_REACT_ACT_ENVIRONMENT
  })
  const text = () => [...controls].map(c => c.text).filter(Boolean).join(' ')
  const field = label => [...controls].find(c => c.accessibilityLabel === label && c.onChangeText)
  const button = label => [...controls].find(c => c.accessibilityLabel === label && c.onPress)
  const type = (label, value) => React.act(async () => field(label).onChangeText(value))
  const enter = label => React.act(async () => field(label).onSubmitEditing())
  async function press(label) {
    const control = button(label)
    assert.ok(control && !control.disabled, label + ' unavailable · ' + text())
    await React.act(async () => { await control.onPress() })
  }
  let screen = 0
  function session(overrides = {}) {
    const key = ++screen
    const data = { ...emptyAcademy(), students: [student], lessons: [lesson], ...overrides }
    const actor = { role: 'teacher', id: 't', name: 'Teacher', studentIds: data.students.map(s => s.id) }
    const state = { saves: [], calls: [], routes: [], messages: [], fail: false, data }
    state.show = async (route, lang = 'en', fresh = data) => {
      const props = { key, actor, route, data: fresh, lang, demo: true, busy: false, toast: message => state.messages.push(message),
        t: (ar, en) => lang === 'ar' ? ar : en,
        go: (name, params) => state.routes.push({ name, ...params }), back: () => state.routes.push('back'),
        save: async batch => {
          state.calls.push(batch)
          if (state.wait) await state.wait
          if (state.fail) return false
          state.saves.push(batch)
          return true
        } }
      await React.act(async () => root.render(React.createElement(Language.Provider, { value: lang },
        React.createElement(TeacherScreen, props))))
    }
    return state
  }

  async function doublePress(label) {
    const action = button(label)
    assert.ok(action && !action.disabled, label)
    await React.act(async () => { await Promise.all([action.onPress(), action.onPress()]) })
  }

  for (const lang of ['ar', 'en']) await suite.test(lang + ' · roster Enter respects blank input, codes, duplicate names and activity', async () => {
    const search = lang === 'ar' ? 'ابحث بالاسم أو الكود أو المستوى' : 'Search by name, code or level'
    const route = { name: 'roster' }
    const first = { ...student, id: 'first', name: 'أحمد', nameEn: 'Adam', code: '00-A10' }
    const second = { ...student, id: 'second', name: 'أحمد', nameEn: 'Adam', code: '00-A1', activity: 'onsite' }
    const other = { ...student, id: 'outside', teacherId: 'other', code: '00-A1', name: 'PRIVATE', nameEn: 'PRIVATE' }
    const state = session({ students: [first, second, other] })
    await state.show(route, lang)
    assert.match(text(), /00-A10/)
    assert.ok(button(lang === 'ar' ? 'ملف الطالب · أحمد · 00-A10' : 'Student profile · Adam · 00-A10'))
    assert.doesNotMatch(text(), /PRIVATE/)
    for (const query of ['', '  ', 'أحمد', 'Adam', '٠٠-A']) {
      await type(search, query)
      await enter(search)
    }
    assert.deepEqual(state.routes, [])
    await type(search, ' ۰۰-a١ ')
    assert.match(text(), /00-A1 .*00-A10/)
    await enter(search)
    assert.deepEqual(state.routes, [{ name: 'student', id: 'second' }])
    await type(search, '')
    await press(lang === 'ar' ? 'عن بُعد' : 'Online')
    await enter(search)
    assert.equal(state.routes.length, 1)
    await type(search, 'Adam')
    await enter(search)
    assert.equal(state.routes.at(-1).id, 'first')
    const duplicate = session({ students: [first, second, { ...student, code: '٠٠-a١' }] })
    await duplicate.show(route, lang)
    await type(search, '00-A1')
    await enter(search)
    assert.deepEqual(duplicate.routes, [])
  })

  await suite.test('correct a published absence, retry a failed save and publish an explicit zero', async () => {
    const state = session({ evaluations: [{ ...report, attendance: 'excused', published: true }] })
    await state.show(evaluate)
    await press('Late')
    assert.equal(field('Memorization').value, '')
    await press('Publish changes · Pupil')
    assert.match(text(), /at least one score/)
    assert.doesNotMatch(text(), /or save a draft/)
    assert.deepEqual(state.saves, [])
    await type('Commitment', '٠')
    state.fail = true
    await press('Publish changes · Pupil')
    assert.equal(field('Commitment').value, '٠')
    assert.match(text(), /try again/)
    assert.deepEqual(state.routes, [])
    state.fail = false
    await press('Publish changes · Pupil')
    assert.deepEqual(state.saves[0][0].record.quran, { commitment: 0 })
    assert.equal(state.saves[0][0].record.id, 'r')
    assert.deepEqual(state.routes, [{ name: 'report', id: 'r' }])
  })

  await suite.test('rapid marks on two rows survive a failed batch and a double tap retries only once', async () => {
    const second = { ...student, id: 's2', code: '00-A2' }
    const state = session({ students: [student, second], lessons: [{ ...lesson, studentIds: ['s1', 's2'] }] })
    await state.show({ name: 'attendance', id: lesson.id })
    const late = [...controls].filter(c => c.accessibilityLabel === 'Late' && c.onPress)
    const absent = [...controls].filter(c => c.accessibilityLabel === 'Absent' && c.onPress)
    await React.act(async () => { late[0].onPress(); absent[1].onPress() })
    assert.match(text(), /Recorded · 2\/2/)
    state.fail = true
    await doublePress('Save attendance')
    assert.equal(state.calls.length, 1)
    assert.match(text(), /try again/)
    assert.deepEqual(state.routes, [])
    state.fail = false
    await doublePress('Save attendance')
    assert.equal(state.calls.length, 2)
    assert.deepEqual(state.saves[0].map(({ record: r }) => [r.lessonId, r.studentId, r.attendance, r.published]),
      [['l', 's1', 'late', false], ['l', 's2', 'absent', false]])
    assert.deepEqual(state.routes, [{ name: 'lesson', id: 'l' }])
  })

  await suite.test('a new pending excuse blocks stale attendance and reload requires explicit discard', async () => {
    const state = session()
    const route = { name: 'attendance', id: lesson.id }
    await state.show(route)
    await press('Mark remaining present (1)')
    const old = button('Save attendance')
    const pending = { kind: 'excuse', status: 'pending', studentId: student.id, lessonId: lesson.id }
    await state.show(route, 'en', { ...state.data, tickets: [pending] })
    assert.equal(button('Save attendance').disabled, true)
    await React.act(async () => { await old.onPress() })
    assert.equal(state.calls.length, 0)
    await press('Load latest version')
    await press('Keep my edits')
    assert.match(text(), /Recorded · 1\/1/)
    await press('Load latest version')
    await press('Discard my edits and reload')
    assert.match(text(), /Recorded · 0\/1/)
    assert.equal(button('Mark remaining present (1)'), undefined)
    await press('Excused')
    await press('Save attendance')
    assert.equal(state.saves[0][0].record.attendance, 'excused')
  })

  await suite.test('bulk marking and a partial refresh keep the individual mark and protect a newly published row', async () => {
    const second = { ...student, id: 's2', code: '00-A2' }
    const state = session({ students: [student, second], lessons: [{ ...lesson, studentIds: ['s1', 's2'] }] })
    const route = { name: 'attendance', id: lesson.id }
    await state.show(route)
    const late = button('Late'), bulk = button('Mark remaining present (2)')
    await React.act(async () => { late.onPress(); bulk.onPress() })
    const published = { ...report, id: 'second', studentId: second.id, attendance: 'excused', published: true }
    await state.show(route, 'en', { ...state.data, evaluations: [published] })
    assert.equal(button('Save attendance').disabled, true)
    assert.match(text(), /Your other marks will stay. Pupil · 00-A2/)
    await press('Load latest version')
    await press('Replace changed marks only')
    assert.match(text(), /Excused · Published/)
    assert.equal(button('Open report · Pupil · 00-A2').disabled, true)
    await press('Save attendance')
    assert.equal(state.saves[0].length, 1)
    assert.equal(state.saves[0][0].record.attendance, 'late')
    assert.equal(state.saves[0][0].record.studentId, student.id)
  })

  await suite.test('a moved lesson requires a fresh roll call and never carries marks across times', async () => {
    const state = session()
    const route = { name: 'attendance', id: lesson.id }
    await state.show(route, 'ar')
    await press('متأخر')
    await state.show(route, 'ar', { ...state.data, lessons: [{ ...lesson, time: '15:00' }] })
    assert.equal(button('حفظ الحضور').disabled, true)
    await press('فتح آخر نسخة')
    await press('تجاهل تعديلاتي وفتح آخر نسخة')
    assert.match(text(), /تم التسجيل · 0\/1/)
    assert.equal(button('حفظ الحضور').disabled, true)
    assert.deepEqual(state.calls, [])
  })

  await suite.test('a changed attendance requirement does not hide an unsaved score before review', async () => {
    const state = session()
    await state.show(evaluate)
    await type('Commitment', '7')
    const pending = { kind: 'excuse', status: 'pending', studentId: student.id, lessonId: lesson.id }
    await state.show(evaluate, 'en', { ...state.data, tickets: [pending] })
    assert.equal(field('Commitment').value, '7')
    assert.equal(button('Publish report · Pupil').disabled, true)
    await press('Load latest version')
    await press('Discard my edits and reload')
    assert.equal(field('Commitment'), undefined)
    assert.match(text(), /Choose attendance before saving/)
    await press('Publish report · Pupil')
    assert.deepEqual(state.calls, [])
  })

  await suite.test('a stale evaluation retains local notes and loads a newly published report only on request', async () => {
    const state = session({ evaluations: [report] })
    await state.show(evaluate)
    await type('Notes for the family', 'My edits')
    const latest = { ...report, notes: 'Office update', published: true, quran: { revision: 8 } }
    await state.show(evaluate, 'en', { ...state.data, evaluations: [latest] })
    assert.equal(field('Notes for the family').value, 'My edits')
    assert.equal(button('Publish changes · Pupil').disabled, true)
    await press('Load latest version')
    await press('Discard my edits and reload')
    assert.equal(field('Notes for the family').value, latest.notes)
    assert.equal(field('Revision').value, '8')
    assert.equal(button('Save draft · Pupil'), undefined)
    await type('Notes for the family', 'Reviewed')
    await doublePress('Publish changes · Pupil')
    assert.equal(state.calls.length, 1)
    assert.equal(state.saves[0][0].record.id, report.id)
    assert.equal(state.saves[0][0].record.notes, 'Reviewed')
    assert.deepEqual(state.routes, [{ name: 'report', id: report.id }])
  })

  await suite.test('saving freezes the current form and a late success cannot redirect another pupil', async () => {
    const second = { ...student, id: 's2', nameEn: 'Second', code: '00-A2' }
    const state = session({ students: [student, second], lessons: [{ ...lesson, studentIds: ['s1', 's2'] }] })
    await state.show(evaluate)
    assert.match(text(), /Pupil · 00-A1 · Present/)
    assert.match(text(), /Next after publishing · Second · 00-A2/)
    await React.act(async () => {
      field('Commitment').onChangeText('9')
      field('Revision').onChangeText('0')
      field('Memorized').onChangeText('First')
      field('Revised').onChangeText('Second')
    })
    let release, saving
    state.wait = new Promise(resolve => { release = resolve })
    const publish = button('Publish report · Pupil'), draft = button('Save draft · Pupil')
    await React.act(async () => { saving = publish.onPress(); await draft.onPress() })
    assert.equal(state.calls.length, 1)
    assert.equal(button('Save draft · Pupil').disabled, true)
    assert.equal(button('Absent').disabled, true)
    assert.equal(field('Notes for the family').editable, false)
    await state.show({ ...evaluate, sub: second.id })
    assert.equal(field('Commitment').value, '')
    await React.act(async () => { release(); await saving })
    const saved = state.saves[0][0].record
    assert.equal(saved.studentId, 's1')
    assert.equal(saved.lessonId, 'l')
    assert.deepEqual(saved.quran, { commitment: 9, revision: 0 })
    assert.deepEqual(saved.work, { memorized: 'First', revised: 'Second' })
    assert.deepEqual(state.routes, [])
    assert.deepEqual(state.messages, [])
    assert.ok(button('Publish report · Second'))
  })

  await suite.test('a rejected save keeps the Arabic evaluation editable for retry', async () => {
    const state = session()
    await state.show(evaluate, 'ar')
    await type('الالتزام', '٨')
    await type('ملاحظات للأسرة', 'متابعة')
    state.wait = Promise.reject(new Error('synthetic failure'))
    await press('نشر التقرير · طالب')
    assert.match(text(), /حاول مرة أخرى/)
    assert.equal(field('الالتزام').value, '٨')
    assert.equal(field('ملاحظات للأسرة').value, 'متابعة')
    assert.deepEqual(state.routes, [])
    state.wait = undefined
    await press('نشر التقرير · طالب')
    assert.equal(state.saves.length, 1)
    assert.equal(state.saves[0][0].record.quran.commitment, 8)
    assert.doesNotMatch(text(), /حاول مرة أخرى/)
  })

  await suite.test('replacing an imported academy percentage needs explicit confirmation', async () => {
    const state = session({ evaluations: [{ ...report, published: true, quran: {}, schoolPercent: 92.75 }] })
    await state.show(evaluate)
    await type('Commitment', '9')
    await press('Publish changes · Pupil')
    assert.match(text(), /replaces the imported percentage/)
    assert.deepEqual(state.saves, [])
    await press('Confirm · Publish changes · Pupil')
    assert.equal(state.saves[0][0].record.schoolPercent, undefined)
    assert.deepEqual(state.saves[0][0].record.quran, { commitment: 9 })
  })

  await suite.test('format changes can be cancelled without losing hidden scores or accidentally publishing', async () => {
    const state = session({ evaluations: [{ ...report, quran: { manners: 0 } }] })
    await state.show(evaluate)
    await press('Four scores')
    await press('Save draft · Pupil')
    assert.match(text(), /discard these scores · Manners/)
    assert.equal(button('Publish report · Pupil'), undefined)
    await press('Cancel')
    await press('Detailed')
    assert.equal(field('Manners').value, '0')
    await press('Absent')
    await press('Save draft · Pupil')
    assert.deepEqual(state.saves, [])
    await press('Confirm · Save draft · Pupil')
    assert.equal(state.saves[0][0].record.published, false)
    assert.equal(state.saves[0][0].record.quran, undefined)
    assert.equal(state.saves[0][0].record.notes, report.notes)
  })

  await suite.test('attendance requires confirmation for classwork alone and keeps the assignment', async () => {
    const assignment = { surah: 2, from: 12, to: 15 }
    const state = session({ evaluations: [{ ...report, work: { revised: 'Lesson content' }, assignment }] })
    await state.show({ name: 'attendance', id: 'l' })
    await press('Absent')
    await press('Save attendance')
    assert.deepEqual(state.saves, [])
    assert.match(text(), /classwork for Pupil/)
    await press('Confirm absence and clear assessment')
    assert.equal(state.saves[0][0].record.work, undefined)
    assert.deepEqual(state.saves[0][0].record.assignment, assignment)
  })

  await suite.test('a filtered bulk action cannot mark pupils outside the search', async () => {
    const students = Array.from({ length: 7 }, (_, i) => ({ ...student, id: 'p' + i, code: 'C' + i }))
    const state = session({ students, lessons: [{ ...lesson, studentIds: students.map(s => s.id) }] })
    await state.show({ name: 'attendance', id: 'l' })
    await type('Find a student', 'ـ')
    assert.equal(button('Mark matching students present (7)'), undefined)
    await type('Find a student', 'C2')
    await press('Mark matching students present (1)')
    assert.match(text(), /Recorded · 1\/7/)
    assert.equal(button('Save attendance').disabled, true)
    await press('Show remaining unmarked students')
    assert.equal(field('Find a student').value, '')
    assert.doesNotMatch(text(), /C2/)
    await press('Mark remaining present (6)')
    await press('Save attendance')
    assert.equal(state.saves[0].length, 7)
    assert.ok(state.saves[0].every(change => change.record.attendance === 'present' && !change.record.published))
  })

  for (const lang of ['ar', 'en']) await suite.test(lang + ' · published report lookup distinguishes namesakes and uses the exact lesson', async () => {
    const t = (ar, en) => lang === 'ar' ? ar : en
    const second = { ...student, id: 's2', code: '00-B2' }
    const first = { ...lesson, studentIds: [student.id, second.id] }
    const other = { ...lesson, id: 'other', date: '2026-11-30', studentIds: [second.id] }
    const reports = [{ ...report, published: true }, { ...report, id: 'r2', studentId: second.id, published: true },
      { ...report, id: 'r3', lessonId: other.id, studentId: second.id, published: true }]
    const state = session({ students: [student, second], lessons: [first, other], evaluations: reports })
    await state.show({ name: 'reports' }, lang)
    await press(t('المنشورة', 'Published'))
    const search = t('ابحث عن طالب أو حصة أو تاريخ', 'Search students, lessons or dates')
    await type(search, t(student.name, student.nameEn))
    await enter(search)
    assert.match(text(), /00-A1/)
    assert.match(text(), /00-B2/)
    const actions = [...controls].filter(c => c.onPress && c.accessibilityLabel?.startsWith(t('عرض التقرير · ', 'View report · ')))
    assert.equal(new Set(actions.map(c => c.accessibilityLabel)).size, 3)
    assert.ok(text().includes(t('راجع كود الطالب وموعد الحصة.', 'Check the student code and lesson time.')))
    await type(search, '00-B2')
    await enter(search)
    assert.deepEqual(state.routes, [])
    await type(search, 'missing')
    assert.ok(text().includes(t('امسح البحث', 'Clear the search')))
    await press(t('مسح البحث', 'Clear search'))
    assert.equal(field(search).value, '')
    await type(search, '٠٠-B۲ 2026-11-30')
    await enter(search)
    assert.deepEqual(state.routes, [{ name: 'report', id: 'r3' }])
    await state.show(state.routes[0], lang)
    await press(t('تعديل التقييم', 'Edit evaluation'))
    assert.deepEqual(state.routes[1], { name: 'evaluate', id: other.id, sub: second.id })
    assert.equal(state.calls.length, 0)
  })

  await suite.test('a report leaves the open recent list after its 24-hour window', async context => {
    const now = Date.parse('2026-12-02T11:59:45Z')
    context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
    const state = session({ evaluations: [{ ...report, published: true }] })
    await state.show({ name: 'reports', sub: 'recent' })
    assert.match(text(), /00-A1/)
    await React.act(async () => { context.mock.timers.tick(60_000) })
    assert.doesNotMatch(text(), /00-A1/)
    assert.match(text(), /No matching reports/)
    await state.show({ name: 'report', id: report.id })
  })

  await suite.test('a report passage opens an editable plan task with no automatic family write', async () => {
    const revision = { surah: 2, from: 10, to: 14 }
    const published = { ...report, published: true, review: revision, assignment: { surah: 1, from: 1, to: 2 } }
    const state = session({ evaluations: [published], plan: [{ id: 'other', studentId: 's1', kind: 'revise',
      passage: revision, date: plusDays(today(), 1), done: false }] })
    await state.show({ name: 'report', id: 'r' })
    await press('Plan revision')
    assert.deepEqual(state.routes, [{ name: 'report', id: 'r', sub: 'plan-review' }])
    await state.show(state.routes[0])
    assert.equal(field('From ayah').value, '10')
    assert.equal(field('To ayah').value, '14')
    assert.equal(field('Notes for the student').value, '')
    assert.match(text(), /already planned/)
    assert.deepEqual(state.saves, [])
    await press('Today')
    assert.doesNotMatch(text(), /already planned/)
    await doublePress('Save task · Pupil')
    assert.equal(state.calls.length, 1)
    assert.equal(state.saves[0].length, 1)
    const [{ collection, record }] = state.saves[0]
    assert.equal(collection, 'plan')
    assert.deepEqual(record, { id: record.id, studentId: 's1', date: today(), kind: 'revise', done: false, passage: revision, note: '' })
    assert.equal(state.routes.at(-1), 'back')
  })

  await suite.test('a changed source passage blocks a stale plan and keeps the teacher’s own edits', async () => {
    const published = { ...report, published: true, assignment: { surah: 1, from: 1, to: 3 } }
    const state = session({ evaluations: [published] })
    const route = { name: 'report', id: 'r', sub: 'plan-assignment' }
    await state.show(route)
    await type('Notes for the student', 'Read slowly')
    const revised = { ...published, assignment: { surah: 1, from: 4, to: 6 } }
    await state.show(route, 'en', { ...emptyAcademy(), students: [student], lessons: [lesson], evaluations: [revised] })
    assert.equal(field('Notes for the student').value, 'Read slowly')
    assert.equal(field('From ayah').value, '1')
    assert.equal(button('Save task · Pupil').disabled, true)
    assert.deepEqual(state.saves, [])
    await press('Load latest version')
    await press('Discard my edits and reload')
    assert.equal(field('From ayah').value, '4')
    assert.equal(field('To ayah').value, '6')
    assert.equal(field('Notes for the student').value, '')
    assert.equal(state.calls.length, 0)
  })

  await suite.test('removed passages keep unsaved notes for copying only while the original report stays available', async () => {
    const published = { ...report, published: true, review: { surah: 2, from: 12, to: 15 } }
    const state = session({ evaluations: [published] })
    const route = { name: 'report', id: report.id, sub: 'plan-review' }
    await state.show(route)
    await type('Notes for the student', 'Practice in pairs')
    const old = button('Save task · Pupil')
    const fresh = { ...state.data, evaluations: [{ ...published, review: undefined }] }
    await state.show(route, 'en', fresh)
    assert.match(text(), /passage was removed/)
    assert.match(text(), /Practice in pairs/)
    assert.equal(button('Save task · Pupil'), undefined)
    await React.act(async () => { await old.onPress() })
    assert.equal(state.calls.length, 0)
    await press('Back to report')
    assert.deepEqual(state.routes, ['back'])
    await state.show(route, 'en', { ...fresh, lessons: [{ ...lesson, status: 'cancelled' }] })
    assert.match(text(), /Page unavailable/)
    assert.doesNotMatch(text(), /Practice in pairs/)
    await session(fresh).show(route)
    assert.match(text(), /Page unavailable/)
  })

  for (const changed of ['student', 'lesson']) await suite.test('a different ' + changed + ' with the same passage cannot inherit a plan', async () => {
    const published = { ...report, published: true, assignment: { surah: 1, from: 1, to: 3 } }
    const second = { ...student, id: 's2', code: '00-A2' }
    const lessons = [{ ...lesson, studentIds: ['s1', 's2'] }, { ...lesson, id: 'l2', time: '15:00' }]
    const state = session({ students: [student, second], lessons, evaluations: [published] })
    const route = { name: 'report', id: report.id, sub: 'plan-assignment' }
    await state.show(route)
    assert.match(text(), /Lesson/)
    await type('Notes for the student', 'First pupil only')
    const priorSave = button('Save task · Pupil')
    const updated = changed === 'student' ? { ...published, studentId: 's2' } : { ...published, lessonId: 'l2' }
    await state.show(route, 'en', { ...state.data, evaluations: [updated] })
    assert.equal(field('Notes for the student').value, 'First pupil only')
    assert.doesNotMatch(text(), /00-A2|3:00 PM/)
    assert.equal(button('Save task · Pupil').disabled, true)
    await React.act(async () => { await priorSave.onPress() })
    assert.equal(state.calls.length, 0)
    await press('Load latest version')
    await press('Discard my edits and reload')
    assert.equal(field('Notes for the student').value, '')
    assert.match(text(), changed === 'student' ? /00-A2/ : /3:00 PM/)
    await press('Save task · Pupil')
    assert.equal(state.saves[0][0].record.studentId, updated.studentId)
    assert.equal(state.saves[0][0].record.note, '')
  })

  await suite.test('ambiguous and blank surah searches cannot replace a report passage on Enter', async () => {
    const published = { ...report, published: true, assignment: { surah: 2, from: 10, to: 14 } }
    const state = session({ evaluations: [published] })
    await state.show({ name: 'report', id: 'r', sub: 'plan-assignment' })
    await press('Change surah')
    const search = 'Surah name or number'
    await enter(search)
    await type(search, 'al')
    await enter(search)
    assert.equal(field('From ayah').value, '10')
    assert.equal(field('To ayah').value, '14')
    await type(search, '٣')
    await enter(search)
    assert.equal(field(search), undefined)
    assert.equal(field('From ayah').value, '1')
    assert.equal(field('To ayah').value, '1')
    assert.deepEqual(state.calls, [])
  })

  await suite.test('finish lesson and archive daily report each write once on a double tap', async context => {
    context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T12:00:00Z') })
    const state = session({ evaluations: [{ ...report, published: true }] })
    await state.show({ name: 'lesson', id: 'l' })
    await doublePress('Finish lesson')
    assert.equal(state.calls.length, 1)
    assert.deepEqual(state.saves[0], [{ collection: 'lessons', record: { ...lesson, status: 'complete' } }])
    assert.deepEqual(state.routes, [{ name: 'today' }])
    await state.show({ name: 'reports', sub: 'daily' })
    await type('Date (YYYY-MM-DD)', lesson.date)
    await doublePress('Archive daily report')
    assert.equal(state.calls.length, 2)
    assert.equal(state.saves[1][0].collection, 'work')
    assert.equal(state.saves[1][0].record.date, lesson.date)
  })

  await suite.test('the in-app notice preview names the pupil and code and retries without duplicating the notice', async () => {
    const state = session()
    await state.show({ name: 'student', id: 's1', sub: 'notice' })
    await type('Title', '  Practice  ')
    await type('Notice text', '  Please revise the lesson.  ')
    await press('Preview notice')
    assert.match(text(), /For the family of Pupil · 00-A1/)
    assert.match(text(), /Practice Please revise the lesson\./)
    assert.deepEqual(state.saves, [])
    state.fail = true
    await press('Post notice')
    assert.match(text(), /Please revise the lesson\./)
    state.fail = false
    await press('Post notice')
    assert.equal(state.saves.length, 1)
    const [{ collection, record }] = state.saves[0]
    assert.equal(collection, 'notices')
    assert.equal(record.studentId, 's1')
    assert.equal(record.body, 'Please revise the lesson.')
    assert.equal(button('Post notice'), undefined)
  })
})

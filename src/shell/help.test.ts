import test from 'node:test'
import assert from 'node:assert/strict'
import { searchTopics, topicsFor } from './help.ts'

test('help topics are unique, bilingual, appropriate for the signed-in role and linked to real screens', () => {
  for (const role of ['parent', 'teacher', 'manager', 'coordinator', 'visitor'] as const) {
    const topics = topicsFor(role, true)
    assert.equal(topics.length, new Set(topics.map(q => q.key)).size)
    for (const topic of topics) {
      for (const [ar, en] of [topic.action, topic.question, topic.detail]) {
        assert.match(ar, /[\u0621-\u064a]/)
        assert.match(en, /[a-z]/i)
      }
      assert.notEqual(topic.route.name, 'help')
    }
    const names = topics.map(x => x.route.name)
    assert.equal(names.includes('messages'), role !== 'visitor')
    assert.equal(names.includes('requests'), role === 'manager' || role === 'coordinator')
    assert.equal(names.includes('staff'), role === 'manager')
    assert.equal(names.includes('family'), role === 'parent')
    assert.equal(names.includes('profile'), role === 'parent')
    assert.equal(names.includes('plan'), role === 'parent')
    assert.equal(names.includes('library'), role !== 'parent' && role !== 'visitor')
  }
  assert.equal(topicsFor('visitor',true)[0].route.sub, 'familySignIn')
  assert.equal(topicsFor('visitor',false)[0].route.name, 'login')
  assert.equal(topicsFor('parent',true,false,true).some(x=>x.route.name==='learning'), false)
  assert.equal(topicsFor('parent',true).some(x=>x.route.sub==='reactivate'), false)
  assert.equal(topicsFor('parent',true,true)[0].route.name, 'schedule')
  assert.equal(topicsFor('parent',true,true).filter(x=>x.route.sub==='reactivate').length, 1)
})

test('visitors can find distinct staff access instructions in each language', () => {
  for (const demo of [true, false]) for (const q of ['معلم', 'الإداري', 'manager', 'teacher']) {
    const help = searchTopics(topicsFor('visitor', demo), q)
    assert.ok(help.some(topic => topic.group === 'work' && topic.route.name === 'contact'))
  }
})

test('Arabic spelling, synonyms and English find the right actions in the same family index', () => {
  const topics = topicsFor('parent',true)
  assert.ok(topics.length >= 19)
  for (const [query, name, sub] of [
    ['تَقْيِيم المعلّم', 'quality', 'rating'], ['إيصال التحويل', 'payments', 'new'],
    ['weekly times', 'change', 'permanent'], ['الرسائل الصوتية', 'messages', 'audio'],
    ['تكليفات', 'messages', 'assignments'], ['أرشيف الصور', 'messages', 'images'],
    ['تغيير ميعاد مؤقت', 'change', 'temporary'], ['upload proof', 'payments', 'new'],
    ['اخوة', 'family', undefined], ['زوم', 'schedule', undefined],
  ]) {
    assert.ok(searchTopics(topics, query!).some(x=>x.route.name===name && x.route.sub===sub), query)
  }
  assert.deepEqual(searchTopics(topics,'hours-on-mars'), [])
  assert.ok(searchTopics(topics, '', 'fees').every(x=>x.group==='fees'))
  assert.equal(searchTopics(topics,'تكليفات', 'fees').length,0)
})

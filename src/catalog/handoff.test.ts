import assert from 'node:assert/strict'
import test from 'node:test'
import type { Activity, Actor, T } from '../core/types'
import { buildRegistration, registrationFields, reviewRows } from './application'
import { intents, programName } from './content'
import { destinations, publicPhones } from './destinations'
import { clearCatalogDrafts, draftKey, example, latestReference, receivedRequest, saveDraft, submitDraft } from './drafts'
import { requestLink, requestPreview } from './handoff'
import { accents, activityColors } from './palette'
import { c, setScheme } from '../ui/palette'
import { policyCopy, policyWarning } from './policies'
import { campDestination } from './publicConfig'

const guest: Actor = {role:'visitor', id:'visitor', name:'', studentIds:[]}
const en: T = (_, value) => value
const ar: T = value => value

test('the last received request alone can be previewed, scoped by reference, actor, role, mode and activity', async t => {
  t.after(clearCatalogDrafts)
  const key = draftKey(guest, false, 'online', 'join')
  const form = {...example('online','first'), agreed:true}
  const request = buildRegistration(form, 'online', 'join', en)!
  const current = () => receivedRequest(guest, false, 'online', 'remote-1')
  saveDraft(key, form)
  assert.equal(current(), undefined)
  await submitDraft(key, request, async () => undefined, 'join')
  assert.equal(current(), undefined)
  await submitDraft(key, request, async () => 'remote-1', 'join')
  assert.equal(latestReference(key), 'remote-1')
  assert.deepEqual(current(), {...request, id:'remote-1'})
  assert.equal(receivedRequest(guest, true, 'online', 'remote-1'), undefined)
  assert.equal(receivedRequest(guest, false, 'camp', 'remote-1'), undefined)
  assert.equal(receivedRequest({...guest, id:'other'}, false, 'online', 'remote-1'), undefined)
  assert.equal(receivedRequest({...guest, role:'manager'}, false, 'online', 'remote-1'), undefined)
  assert.equal(receivedRequest(guest, false, 'online', request.id), undefined)
  assert.equal(receivedRequest(guest, false, 'online'), undefined)
  request.preferredDays.push('Later edit')
  request.extra!.edited = 'Later edit'
  saveDraft(key, {...form, name:'Later edit'})
  assert.doesNotMatch(requestPreview(current()!, en).text, /Later edit/)
  await submitDraft(key, request, async () => 'remote-2', 'join')
  assert.equal(current(), undefined)
  assert.equal(latestReference(key), 'remote-2')
  clearCatalogDrafts()
  assert.equal(latestReference(key), undefined)
  assert.equal(receivedRequest(guest, false, 'online', 'remote-2'), undefined)
})

test('the preview excludes stale replies after a session change', async () => {
  const key = draftKey(guest, false, 'camp', 'join')
  const form = {...example('camp','first'), agreed:true}
  saveDraft(key, form)
  const request = buildRegistration(form, 'camp', 'join', en)!
  const pending = submitDraft(key, request, async () => 'stale-reference', 'join')
  clearCatalogDrafts()
  assert.equal(await pending, undefined)
  assert.equal(receivedRequest(guest,false,'camp','stale-reference'), undefined)
})

test('all 6 programmes, 11 request types and both languages use the confirmed fields and a fixed recipient', () => {
  for (const lang of [ar,en]) for (const activity of Object.keys(intents) as Activity[]) for (const intent of intents[activity]) {
    const form = {...example(activity, 'fifth'), agreed:true, notes:'Hello & ?text=x# + 🙂\nسؤال تجريبي'}
    const request = buildRegistration(form, activity, intent, lang)!
    const accepted = {...request, id:'server-123', assignedTeacher:'internal-only', response:'internal-only'}
    const preview = requestPreview(accepted, lang)
    const url = new URL(requestLink(accepted, lang, false)!)
    assert.equal(url.origin, 'https://wa.me')
    assert.equal(url.pathname, '/' + destinations(lang)[activity].recipient.slice(1))
    assert.equal(preview.recipient, '+' + url.pathname.slice(1))
    assert.deepEqual([...url.searchParams], [['text', preview.text]])
    assert.equal(url.hash, '')
    assert.equal(requestLink(accepted, lang, true), undefined)
    assert.ok(preview.text.includes('server-123') && preview.text.includes(programName(lang, activity)))
    assert.ok(!preview.text.includes(request.id) && !preview.text.includes('internal-only'))
    for (const [label,value] of reviewRows(registrationFields(form,activity,intent,lang),lang))
      assert.ok(preview.text.replaceAll('\u200e','').includes(label + ' · ' + value), label)
    assert.ok(!destinations(lang)[activity].text?.includes(accepted.name))
  }
})

test('long or unencodable notes never generate a silently truncated application link', () => {
  for (const notes of ['س'.repeat(4000), 'note\uD800']) {
    const request = buildRegistration({...example('football','first'), agreed:true, notes},'football','trial',ar)!
    assert.ok(requestPreview(request,ar).text.includes(notes))
    assert.equal(requestLink(request,ar,false), undefined)
  }
})

test('a transfer destination requires an explicit Sirat number, never a contact or a demo value', () => {
  const fixture = '01' + '0'.repeat(9)
  assert.equal(campDestination(false,''), undefined)
  assert.equal(campDestination(true,fixture), undefined)
  for (const value of ['', ' ' + fixture + '\n' + fixture, 'javascript:void(0)', 'tel:' + fixture, '*9#',
    '011', '011 00', '019' + '0'.repeat(8), '0'.repeat(11), fixture + '#', fixture + 'x',
    ...Object.values(publicPhones).map(value => '+' + value)]) assert.equal(campDestination(false,value), undefined)
  assert.equal(campDestination(false,'+2' + fixture), fixture)
  assert.equal(campDestination(false, '٠١' + '٠'.repeat(9)), fixture)
  assert.equal(campDestination(false,fixture), fixture)
})

test('monthly and half-month preferences are optional and stay limited to online enrolment', () => {
  const form = {...example('online','first'), agreed:true}
  for (const period of ['month','half'] as const) {
    const expected = period === 'month' ? 'Full month' : 'Half month'
    const request = buildRegistration({...form,period}, 'online','join',en)!
    assert.equal(request.extra?.['Preferred subscription'], expected)
    assert.ok(requestPreview(request, en).text.includes(expected))
    assert.equal(buildRegistration({...form,period},'online','group',en)?.extra?.['Preferred subscription'], undefined)
    assert.equal(buildRegistration({...form,period},'onsite','join',en)?.extra?.['Preferred subscription'], undefined)
  }
  assert.equal(buildRegistration(form,'online','join',en)?.extra?.['Preferred subscription'], undefined)
})

test('lesson terms separate the six-hour deadline and advice, 24-hour receipt hold and online refund', () => {
  for (const t of [ar,en]) {
    const rules = policyCopy(t,'rules')
    const get = (arTitle:string,enTitle:string) => rules.find(([title]) => title === t(arTitle,enTitle))![1]
    const excuse = get('الاعتذار والتعويض','Absence notices and make-ups')
    const change = get('تغيير موعد حلقة واحدة','Rescheduling one lesson')
    assert.match(excuse, /يُفضّل.*6 ساعات|preferably 6 hours/)
    assert.match(change, /6 ساعات على الأقل|at least 6 hours/)
    assert.doesNotMatch(excuse + change, /12|24/)
    assert.match(get('زيادة المدة أو عدد الحلقات','Longer or additional lessons'),/24/)
    assert.match(get('موعد السداد والزيادة السنوية','Payment and annual increase'),/10%.*1 (يوليو|July)/)
    assert.match(get('الاشتراك والتوقف','Subscriptions and pauses'),/نصف شهر|half a month/)
    assert.match(policyWarning(t,'refund',false),/10%.*(لا يُردّ|no refund)/)
    assert.match(policyCopy(t,'refund')[0][1], /لحلقات المقر|on-site Quran/)
  }
})

test('programme and purpose colours meet a 4.5:1 text contrast minimum', t => {
  function luminance(color:string) {
    const channels = [1,3,5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
    const [r,g,b] = channels.map(v => v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4)
    return 0.2126*r + 0.7152*g + 0.0722*b
  }
  const ratio = (a:string, b:string) => {
    const [x,y] = [luminance(a)+0.05, luminance(b)+0.05]
    return Math.max(x/y, y/x)
  }
  t.after(() => setScheme('light'))
  for (const scheme of ['light','dark'] as const) {
    setScheme(scheme)
    for (const {ink,pale} of [...Object.values(accents), ...Object.values(activityColors).map(({ink,tint}) => ({ink, pale:tint}))]) {
      assert.ok(ratio(ink, pale) >= 4.5, scheme+' '+ink)
      assert.ok(ratio(ink, c.white) >= 4.5, scheme+' '+ink+' on a card')
    }
    for (const {hero,onHero} of Object.values(activityColors)) assert.ok(Math.min(ratio(hero, c.onNav), ratio(hero, onHero)) >= 4.5)
  }
})

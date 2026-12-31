import test from 'node:test'
import assert from 'node:assert/strict'
import type { Activity, Actor, T } from '../core/types'
import {
  ageInYears, birthDate, buildRegistration, cleanPhone, emptyForm, firstIncomplete, parseStep, preferredTime,
  registrationFields, reviewRows, validate,
} from './application'
import { describe, intents, programName, refundDifference } from './content'
import { destinations, publicPhones, resolveDestination } from './destinations'
import {
  applicationProgress, clearCatalogDrafts, currentDraft, discardDraft, draftKey, example, matchingReference,
  programSelection, rememberStage, saveDraft, submitDraft,
} from './drafts'
import { policyCopy, policyWarning } from './policies'

const ar: T = a => a
const en: T = (_, e) => e
const activities = Object.keys(intents) as Activity[]
const guest: Actor = {id:'guest', role:'visitor', name:'', studentIds:[]}
const now = '2026-03-10'

test('every programme and request type can be reviewed, then saved pending in either language', () => {
  for (const activity of activities) for (const intent of intents[activity]) for (const t of [ar, en]) {
    const form = example(activity, 'first')
    assert.equal(firstIncomplete(form, activity, intent, t), 'review')
    assert.equal(buildRegistration(form, activity, intent, t), undefined)
    assert.ok(validate(form, activity, intent, 'review', t).agreed)
    const request = buildRegistration({...form, agreed: true}, activity, intent, t)
    assert.ok(request)
    assert.equal(request.status, 'pending')
    assert.equal(request.activity, activity)
    assert.ok(request.id)
    assert.equal(request.assignedTeacher, undefined)
    assert.equal(request.response, undefined)
    assert.equal(request.phone, '+12025550123')
    const rows = reviewRows(registrationFields(form, activity, intent, t), t)
    assert.ok(rows.some(([,value]) => value === request.phone))
    assert.ok(rows.some(([,value]) => value === request.name))
    assert.ok(Object.keys(request.extra ?? {}).length > 1)
    assert.ok(programName(t, activity))
  }
})

test('Cairo calendar age, leap dates, Eastern Arabic digits and phone keyboards', () => {
  assert.equal(birthDate('١/٢/٢٠١٠'), '2010-02-01')
  assert.equal(birthDate('۱۳۰۲۲۰۱۲'), '2012-02-13')
  assert.equal(birthDate('2016-02-29'), '2016-02-29')
  assert.equal(birthDate('29/02/2017'), '')
  assert.equal(birthDate('31/04/2020'), '')
  assert.equal(ageInYears('10/03/2016', now), 10)
  assert.equal(ageInYears('11/03/2016', now), 9)
  assert.ok(Number.isNaN(ageInYears('2027-01-01', now)))
  assert.equal(preferredTime('٧:٠٥'), '07:05')
  assert.equal(preferredTime('١٧٣٠'), '17:30')
  for (const bad of ['24:00','20:60','not a time','07:7']) assert.equal(preferredTime(bad), '')
  assert.equal(cleanPhone('٠٠١ (٢٠٢) ٥٥٥-٠١٢٣'), '+12025550123')
})

test('pasting a formatted phone from an Arabic contact keeps the entire number', () => {
  const phone = '\u200e+١\u00a0(٢٠٢)\u202f٥٥٥‑٠١٢٣\u200f'
  const form = {...example('online','first'),phone,agreed:true}
  assert.equal(buildRegistration(form,'online','join',ar)?.phone,'+12025550123')
  for (const malformed of ['+1\n2025550123', '+1+2025550123', '+1\u202e2025550123', '++12025550123']) {
    assert.ok(validate({...form, phone:malformed},'online','join','student',en).phone)
  }
})

test('online validation requires the actual three-part name, residence, country code, DOB, teacher and valid optional sponsor count', () => {
  const bad = validate({...emptyForm(), name:'Two Names', phone:'01000000000', email:'wrong@host', birth:'11/03/2026'}, 'online', 'join', 'student', en, now)
  assert.ok(bad.name && bad.phone && bad.email && bad.birth && bad.residence)
  const student = {...example('online', 'first'), birth:'01/01/2016', guardian:''}
  assert.ok(validate(student, 'online','join','student',en,now).guardian)
  assert.equal(validate({...student, birth:'01/01/2008'},'online','join','student',en,now).guardian, undefined)
  const opts = validate({...emptyForm(), sponsorship:'-1'}, 'online','join','options',ar)
  assert.ok(opts.teacher && opts.sponsorship && opts.days && opts.time)
  const record = buildRegistration({...student, guardian:'Example', sponsorship:'١.٥', agreed:true}, 'online','join',en, now)
  assert.equal(record, undefined)
  const valid = buildRegistration({...student, guardian:'Example', sponsorship:'٠٢', agreed:true}, 'online','join',en,now)
  assert.equal(valid?.extra?.['Students to sponsor'], '2')
  assert.equal(valid?.extra?.['Date of birth'], '2016-01-01')
  assert.equal(valid?.age, 10)
})

test('Arabic names and notes are accepted while pasted controls fail on their own step', () => {
  const form = {...example('onsite','first'), name:'طالب تجريبي', guardian:'ولي تجريبي', notes:'سؤال\nآخر', agreed:true}
  assert.equal(firstIncomplete(form, 'onsite','join',ar),'review')
  assert.equal(firstIncomplete({...form, name:'طالب\u202eتجريبي'},'onsite','join',ar),'student')
  assert.ok(validate({...form, notes:'\u0000'}, 'onsite','join','options',ar).notes)
  assert.ok(validate({...form, level:'\u0007'}, 'onsite','join','options',ar).level)
})

test('age limits are inclusive and only applied to the published activities', () => {
  for (const [activity, min, max] of [['camp',7,12],['nursery',2,5]] as const) {
    for (const age of [min-1, min, max, max+1]) {
      const form = {...example(activity,'first'), age:String(age)}
      const errors = validate(form, activity, intents[activity][0], 'student', ar)
      assert.equal(!!errors.age, age < min || age > max)
    }
  }
  for (const age of ['٢','15','١٩']) assert.equal(validate({...example('football','first'),age}, 'football','trial','student',ar).age, undefined)
  for (const age of ['-1','2.5','12e0','٠','121']) assert.ok(validate({...example('camp','first'),age}, 'camp','join','student',en).age)
})

test('hidden fields never leak between topics, branches or scheduling modes', () => {
  const form = {...example('onsite','fifth'), sponsorship:'3', agreed:true}
  const onsite = buildRegistration(form,'onsite','group',en)
  // The office sees one branch whatever language the family used.
  assert.equal(onsite?.branch,'التجمع الخامس')
  assert.ok(reviewRows(registrationFields(form,'onsite','group',en),en).some(([,value]) => value==='Fifth Settlement'))
  assert.equal(onsite?.extra?.['Previous experience'], 'No')
  assert.equal(onsite?.extra?.['Students to sponsor'], undefined)
  assert.equal(onsite?.extra?.['Date of birth'], undefined)
  assert.equal(onsite?.extra?.Teacher, undefined)
  const ditched = buildRegistration({...form, schedule:'ask', time:'bad'}, 'onsite','private',en)
  assert.deepEqual(ditched?.preferredDays, [])
  assert.equal(ditched?.preferredTime,'')
  assert.ok(ditched?.extra?.Schedule)
  const join = buildRegistration(form,'football','join',en)
  assert.deepEqual(join?.preferredDays, [])
  assert.equal(join?.preferredTime, '')
  assert.equal(join?.branch,'التجمع الأول')
  const trial = buildRegistration({...form, previous:''}, 'football','trial',en)
  assert.equal(trial?.extra?.['Previous experience'], undefined)
  assert.equal(trial?.preferredTime,'17:30')
  assert.deepEqual(trial?.preferredDays, ['Monday','Thursday'])
  assert.equal(buildRegistration({...form, previous:''},'football','join',en), undefined)
  assert.equal(buildRegistration(form, 'camp','trial',en),undefined)
  assert.equal(buildRegistration({...form, track:'girls'}, 'course','interest',en),undefined)
  assert.equal(buildRegistration({...form, track:'sahab'},'camp','join',ar),undefined)
})

test('routes default to a valid programme-specific form and allow only known branch and step names', () => {
  assert.deepEqual(parseStep('football','trial:options:first'), {intent:'trial',stage:'options',branch:'first'})
  assert.deepEqual(parseStep('onsite','private:review:fifth'), {intent:'private',stage:'review',branch:'fifth'})
  assert.deepEqual(parseStep('camp','trial:unknown:fifth'), {intent:'join',stage:'student',branch:'first'})
  assert.equal(parseStep('course').intent,'interest')
  assert.equal(firstIncomplete(emptyForm(), 'onsite','join',en),'student')
  assert.equal(firstIncomplete({...example('onsite','first'), previous:''}, 'onsite','join',en),'options')
})

test('pricing, application-only course interest, upcoming Sohba, separate refund guidance and demo data disclosure', () => {
  for (const t of [ar, en]) {
    assert.match(describe(t,'onsite','first').fee,/1,150/)
    assert.doesNotMatch(describe(t,'onsite','fifth').fee,/\d/)
    assert.match(describe(t,'football').fee,/1,350/)
    assert.match(describe(t,'camp').fee,/2,000/)
    for (const a of ['course','online','nursery'] as const) assert.doesNotMatch(describe(t,a).fee,/\d/)
    assert.match(refundDifference(t),/10%/)
    assert.equal(policyWarning(t,'refund',true), refundDifference(t))
    assert.equal(policyWarning(t,'rules',false), refundDifference(t))
    assert.notEqual(policyWarning(t,'privacy',true),policyWarning(t,'privacy',false))
    assert.match(JSON.stringify(policyCopy(t,'refund')),/14/)
    assert.match(JSON.stringify(policyCopy(t,'rules')),/24/)
  }
  assert.match(JSON.stringify(describe(en,'camp')), /Sohba camp.*Coming soon/)
  assert.match(JSON.stringify(describe(en,'course')), /Interest only/)
})

test('only fixed public links and exact preview text can go into a handoff', () => {
  for (const t of [ar,en]) {
    for (const link of Object.values(destinations(t))) {
      const url = new URL(link.href)
      if (link.kind === 'whatsapp') {
        assert.equal(url.origin,'https://wa.me')
        assert.equal(url.pathname,'/' + link.recipient.slice(1))
        assert.equal(url.searchParams.get('text'),link.text)
      } else if (link.kind === 'mail') {
        assert.equal(url.pathname,link.recipient)
        assert.equal(url.searchParams.get('body'),link.text)
      } else if (link.kind === 'phone') assert.equal(url.href, 'tel:' + link.recipient)
      else {
        assert.equal(url.protocol,'https:')
        assert.equal(link.href,link.recipient)
      }
      assert.doesNotMatch(link.href, /example\.test|12025550123|Sam%20Example|localhost/)
    }
    for (const id of ['__proto__','constructor','https://example.test','toString']) assert.equal(resolveDestination(t,id),undefined)
  }
  assert.equal(destinations(en).nursery.recipient, '+' + publicPhones.nursery)
  assert.equal(destinations(en).camp.recipient, '+' + publicPhones.camp)
  assert.equal(destinations(ar).private.recipient, '+' + publicPhones.onsite)
  assert.equal(destinations(en).campForm.href, 'https://forms.gle/WAgG2UbeUrAzdRDq9')
})

test('branch and request selection survive Back in the same session only', () => {
  programSelection(guest, true, 'onsite').remember('private','fifth')
  assert.deepEqual(programSelection(guest, true, 'onsite').read(),{intent:'private',branch:'fifth'})
  assert.equal(programSelection(guest, false, 'onsite').read(), undefined)
  assert.equal(programSelection(guest, true, 'football').read(), undefined)
  clearCatalogDrafts()
  assert.equal(programSelection(guest, true, 'onsite').read(),undefined)
})

test('drafts are isolated by user, activity, intent and environment, and retain all fields on failure', async () => {
  const key = draftKey(guest,true,'football','trial')
  const form = {...example('football','first'),agreed:true}
  saveDraft(key,form)
  for (const other of [draftKey(guest,false,'football','trial'), draftKey(guest,true,'football','join'),
    draftKey({...guest,id:'other'},true,'football','trial'),draftKey(guest,true,'online','join')]) {
    assert.equal(currentDraft(other),undefined)
  }
  const record = buildRegistration(form,'football','trial',en)!
  for (const fail of [async () => undefined, async () => {throw new Error('offline')}]) {
    assert.equal(await submitDraft(key,record,fail,'trial'),undefined)
    assert.deepEqual(currentDraft(key)?.form,form)
    assert.equal(currentDraft(key)?.failed,true)
  }
  discardDraft(key)
  assert.equal(currentDraft(key), undefined)
})

test('progress exposes only the current navigation hints, and retries reuse only an unchanged attempt',async t=>{
  clearCatalogDrafts()
  t.after(clearCatalogDrafts)
  const key = draftKey(guest,false,'football','trial')
  const form = {...example('football','first'), name:'أحمد  جميل', agreed:true}
  saveDraft(key,form)
  rememberStage(key,'review')
  const first = buildRegistration(form,'football','trial',ar)!
  const ids:string[]=[]
  await submitDraft(key,first,async r=>{ids.push(r.id);throw new Error('Lost response')},'trial')
  assert.deepEqual(applicationProgress(guest,false).open,[{activity:'football', intent:'trial',sub:'trial:review:first',pending:false}])
  assert.equal(applicationProgress(guest,true).open.length,0)
  assert.equal(applicationProgress({...guest,id:'elsewhere'},false).open.length,0)
  for (const language of [ar,en]) {
    const retry = buildRegistration(form,'football','trial',language)!
    assert.notEqual(retry.id,first.id)
    if (language===en) assert.notDeepEqual(retry.extra,first.extra)
    let replay
    await submitDraft(key,retry,async r=>{ids.push(r.id);replay=r;return undefined},'trial')
    assert.deepEqual(replay,first)
  }
  const changed = {...form,notes:'another time'}
  saveDraft(key,changed)
  const edited = buildRegistration(changed,'football','trial',ar)!
  await submitDraft(key,edited,async r=>{ids.push(r.id);return 'server-accepted'},'trial')
  assert.deepEqual(ids,[first.id,first.id,first.id,edited.id])
  assert.deepEqual(applicationProgress(guest,false),{open:[],last:{id:'server-accepted',activity:'football'}})
  assert.equal(applicationProgress({...guest,role:'teacher'},false).last,undefined)
  assert.equal(applicationProgress(guest,true).last,undefined)
  assert.equal(matchingReference(key,{...form,name:'احمد جميل',phone:'٠٠١ (٢٠٢) ٥٥٥-٠١٢٣'}),'server-accepted')
  assert.equal(matchingReference(key,{...form,phone:'12025550123'}),'server-accepted')
  assert.equal(matchingReference(key,{...form,name:'عمر جميل'}),undefined)
  assert.equal(matchingReference(key,{...form,phone:'+12025550124'}),undefined)
  assert.equal(matchingReference(draftKey(guest,false,'football','join'),form),undefined)
  clearCatalogDrafts()
  assert.equal(applicationProgress(guest,false).last,undefined)
})

test('retries preserve the first attempt across equivalent input and keep real changes distinct', async t => {
  clearCatalogDrafts()
  t.after(clearCatalogDrafts)
  const key = draftKey(guest,false,'online','join')
  const form = {...example('online','first'),agreed:true,sponsorship:'٢',notes:'Sample'}
  const submitted = buildRegistration(form,'online','join',ar)!
  saveDraft(key,form)
  await submitDraft(key,submitted,async () => undefined,'join')
  const retyped = {...form,days:[4,1],sponsorship:'02',time:'١٧٣٠',phone:'12025550123',notes:'  Sample  '}
  saveDraft(key,retyped)
  let replay
  await submitDraft(key,buildRegistration(retyped,'online','join',en)!,async request=>{replay=request;return undefined},'join')
  assert.deepEqual(replay,submitted)
  const changed = {...retyped, schedule:'ask' as const}
  saveDraft(key,changed)
  const edited = buildRegistration(changed,'online','join',en)!
  await submitDraft(key,edited,async request=>{replay=request;return undefined},'join')
  assert.deepEqual(replay,edited)
  const hidden = {...changed,days:[0],time:'18:00'}
  saveDraft(key,hidden)
  await submitDraft(key,buildRegistration(hidden,'online','join',ar)!,async request=>{replay=request;return 'receipt'},'join')
  assert.deepEqual(replay,edited)
})

test('save once on rapid taps, protect pending work and resolve only the returned ID', async () => {
  const key = draftKey(guest,true,'camp','join')
  const form = {...example('camp','first'),agreed:true}
  const record = buildRegistration(form,'camp','join',en)!
  saveDraft(key,form)
  let calls = 0
  let finish!: (id: string) => void
  const save = async () => {calls++; return new Promise<string>(resolve => {finish = resolve})}
  const first = submitDraft(key,record,save,'join')
  discardDraft(key)
  saveDraft(key,emptyForm())
  assert.ok(currentDraft(key)?.pending)
  assert.equal(await submitDraft(key,record,save,'join'),undefined)
  assert.equal(calls,1)
  finish('returned-id')
  assert.equal(await first,'returned-id')
  assert.equal(currentDraft(key),undefined)
  assert.equal(await submitDraft(key,record,save,'join'),undefined)
  saveDraft(key,form)
  const pending = submitDraft(key,record,save,'join')
  clearCatalogDrafts()
  saveDraft(key,emptyForm())
  finish('old-id')
  assert.equal(await pending,undefined)
  assert.deepEqual(currentDraft(key)?.form,emptyForm())
  clearCatalogDrafts()
})

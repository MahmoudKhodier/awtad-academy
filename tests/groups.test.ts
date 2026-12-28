import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSeed, demoActor } from '../src/core/seed.ts'
import type { Draft } from '../src/groups/model.ts'
import { applicant, applicantFields, branches, draft, fieldIssue, findApplicants,
  maskedPhone, visibleTo } from '../src/groups/model.ts'
import { activeCircles } from '../src/groups/circles.ts'
import type { Lesson, T } from '../src/core/types.ts'

const now = new Date('2027-01-02T10:00Z') // noon in Cairo
const data = createSeed(now)
const manager = demoActor('manager',data)
const office = {...demoActor('coordinator',data),branchScope:'أونلاين'}
const form:Draft = {...draft('أونلاين'), name:'  آمِنَة موسى  ', age:'١٠', point:'  سورة الضحى  ', phone:'+00 (۰۰۰) ۰۰۰-۰۰۰۱', reading:'yes'}
const open = applicant(office,form,'open',undefined,now)
const en:T = (_,en) => en

test('group intake canonicalizes Arabic digits and keeps an office record separate from student access',() => {
  assert.deepEqual(open.fields,{branch:'أونلاين',name:'آمِنَة موسى',phone:'+00 (000) 000-0001',age:'10',
    point:'سورة الضحى',reading:'yes',status:'open'})
  assert.equal(fieldIssue(open.fields,en),undefined)
  assert.equal(maskedPhone(open.fields.phone),'•••• 0001')
  assert.equal(open.studentId,undefined)
  const next = applicant(manager,{...draft('',open),note:'  خاص بالمكتب  ',pupilId:'s1'},'archived',open)
  assert.equal(next.fields.note,'خاص بالمكتب')
  assert.equal(next.fields.pupilId,'s1')
  assert.equal(next.authorId,office.id)
  assert.equal(next.createdAt,open.createdAt)
  assert.equal(next.id,open.id)
  assert.equal(open.fields.status,'open')
  assert.equal(next.studentId,undefined)
  assert.equal(next.staffId,undefined)
  assert.equal(next.recipientId,undefined)
  assert.deepEqual(applicantFields({...draft('',next),note:'  ',pupilId:''},'open'),open.fields)
})

test('applicants can be filtered by status, name variants, formatted phone, branch, point and linked profile',() => {
  const archive = applicant(manager,{...form,pupilId:'s1',note:'private note'},'archived')
  const all = [open,archive]
  for (const q of ['امنه موسي','٠٠٠٠٠٠٠١','000-0001','سوره الضحي','اونلاين','موسى ٠٠٠١'])
    assert.deepEqual(findApplicants(all,'open',q,data.students),[open],q)
  assert.deepEqual(findApplicants(all,'archived','younes',data.students),[archive])
  assert.deepEqual(findApplicants(all,'archived','private note',data.students),[])
  assert.deepEqual(findApplicants(all,'archived','Younes',[]),[])
  assert.deepEqual(findApplicants(all,'archived','',data.students),[archive])
  assert.deepEqual(findApplicants(all,'open','wrong',data.students),[])
})

test('scope is applied even to an unfiltered local academy and a later transfer cannot expose a student',() => {
  const linked = applicant(manager,{...form,pupilId:'s1'},'open')
  assert.equal(visibleTo(office,linked,data),true)
  assert.deepEqual(branches(office,data,[open]),['أونلاين'])
  for (const role of ['teacher','parent','visitor'] as const) {
    const actor = demoActor(role,data)
    assert.equal(visibleTo(actor,linked,data),false)
    assert.deepEqual(branches(actor,data,[open]),[])
    assert.deepEqual(activeCircles(actor,data,now),[])
  }
  assert.equal(visibleTo({...office,studentIds:[]},linked,data),false)
  assert.equal(visibleTo({...office,studentIds:[]},open,data),true)
  assert.equal(visibleTo({...office,branchScope:'أونلاين '},open,data),false)
  const moved = {...data,students:data.students.map(s => s.id === 's1' ? {...s,branch:'Other'} : s)}
  assert.equal(visibleTo(office,linked,moved),false)
  assert.equal(visibleTo({...office,branchScope:'Other'},linked,moved),false)
  assert.equal(visibleTo(manager,linked,moved),true)
})

test('active circles use exact Cairo end, exclude unrelated activities and never truncate rosters',() => {
  const base:Lesson = {id:'next',title:'الحلقة',titleEn:'Circle',time:'12:30',date:'2027-01-02',duration:30,
    status:'scheduled',studentIds:['s1','s6'],teacherId:'t1',activity:'online'}
  const lessons:Lesson[] = [base, {...base,id:'now',time:'11:45',studentIds:['s6','s1']},
    {...base,id:'ended',time:'11:30'}, {...base,id:'one',studentIds:['s1']},
    {...base,id:'invalid',time:'26:00'}, {...base,id:'camp',activity:'camp'},
    {...base,id:'complete',status:'complete'}, {...base,id:'cancelled',status:'cancelled'},
    {...base,id:'mixed',studentIds:['s1','s6','s3']}, {...base,id:'gone',studentIds:['s1','s6','gone']},
    {...base,id:'duplicate',studentIds:['s1','s1']}, {...base,id:'other',title:'حلقة أخرى',time:'14:00'}]
  const sample = {...data,lessons}
  const summary = activeCircles(office,sample,now)
  assert.deepEqual(summary.map(c => [c.id,c.running,c.count]),[['now',true,2],['other',false,1]])
  assert.deepEqual(summary[0].students.map(s => s.id),['s6','s1'])
  assert.deepEqual(lessons[1].studentIds,['s6','s1'])
  assert.deepEqual(activeCircles(office,sample,{date:base.date,time:'12:15'}).map(c => c.id),['next','other'])
  assert.deepEqual(activeCircles(manager,sample,now).map(c => c.id),['now','mixed','other'])
  assert.deepEqual(activeCircles(office,data,now),[])
  assert.deepEqual(activeCircles(manager,data,now).map(c => c.next.activity),['onsite'])
})

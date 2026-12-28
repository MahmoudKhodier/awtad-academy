import assert from 'node:assert/strict'
import test from 'node:test'
import type {Evaluation, PlanItem, Route} from '../core/types'
import {readingTarget} from './readingTarget.ts'

const item: PlanItem = {id:'a',studentId:'first',date:'2026-12-27',kind:'revise',done:false,passage:{surah:67,from:1,to:2}}
const report: Evaluation = {
  id:'a',studentId:'first',teacherId:'t',lessonId:'l',attendance:'present',memorization:8,revision:8,
  tajweed:8,behavior:8,notes:'',published:true,createdAt:'2026-12-27',review:{surah:2,from:2,to:3},
}
const link:Route = {name:'learning',id:'a'}
test('reading links keep a plan and a report with the same school id distinct',()=>{
  assert.equal(readingTarget(link,true,'first',[item],[report]).requested,item)
  assert.equal(readingTarget({...link,sub:'review'},true,'first',[item],[report]).assessment,report)
  assert.ok(readingTarget({...link,sub:'assignment'},true,'first',[item],[report]).missing)
  assert.ok(readingTarget({...link,sub:'review'},true,'first',[item],[{...report,published:false}]).missing)
})
test('a stale family link cannot fall through to a sibling or a different task',()=>{
  assert.ok(readingTarget(link,true,'other',[item],[report]).missing)
  assert.ok(readingTarget({...link,sub:'review'},true,'other',[item],[report]).missing)
  assert.ok(readingTarget(link,true,'first',[],[report]).missing)
  assert.deepEqual(readingTarget({name:'learning'},true,'first',[item],[report]),{missing:false})
  assert.deepEqual(readingTarget(link,false,'a',[item],[report]),{missing:false})
})

import { isDeepStrictEqual } from 'node:util'
import type { Academy, Actor, Mutation } from '../src/core/types.ts'
import { seasonBatch, type SeasonMode } from '../src/office/season.ts'
import { allow, check } from './errors.ts'

// Only a manager can start a seasonal adjustment or restore a holiday.
// Other edits to a scheduled lesson follow the normal lesson policy.
export function checkSeason(data:Academy,actor:Actor,changes:Mutation[]){
  const edits=changes.filter(m=>m.collection==='lessons')
  if(!edits.length)return false
  const before=new Map(data.lessons.map(l=>[l.id,l]))
  const notices=changes.filter(m=>m.collection==='notices')
  let mode:SeasonMode|undefined
  for(const {record:l} of edits){
    const old=before.get(l.id)
    if(old?.season && old.status==='cancelled') {
      check(!l.season && l.status==='scheduled','Restore this holiday in the seasonal planner.')
      mode='restore'
    }else if(l.season && l.season!==old?.season)mode=l.season
    else if(old?.season && !l.season && notices.length)mode='restore'
    else if(l.season)check(old && old.season==='ramadan' && old.duration===l.duration &&
      old.date===l.date && l.activity==='online' && l.status!=='cancelled' && old.teacherId===l.teacherId)
  }
  if(!mode)return false
  allow(actor.role==='manager')
  let i=0
  const canonical=seasonBatch(data,actor,mode,edits.map(m=>m.record.id),(_ar,en)=>en,
    new Date(),()=>notices[i++]?.record.id??'')
  check(typeof canonical!=='string' && canonical.length===changes.length && i===notices.length,
    'Check the seasonal plan, participant notices and timings.')
  for(const [index,mutation] of changes.entries()){
    const expected=canonical[index]
    if(mutation.collection==='notices' && expected.collection==='notices')mutation.record.date=expected.record.date
    check(isDeepStrictEqual(mutation,expected),'Review the seasonal update and notices.')
  }
  return true
}

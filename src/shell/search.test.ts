import assert from 'node:assert/strict'
import test from 'node:test'
import {implicitHit,programsForSearch,rankedHits,studentsForSearch,type Hit} from './search.ts'
import type {Actor, Student, T} from '../core/types'

const ar:T = a=>a, en:T = (_,b)=>b
const student: Student = {id:'one',name:'هبة محمد',nameEn:'Heba Mohamed',branch:'east',level:'1',teacherId:'t',code:'A-001',email:'mail@invalid.test',activity:'online'}
const other = {...student,id:'two',name:'هبة محمود',code:'A-0018',nameEn:'Heba Mahmoud'}
const actor: Actor = {role:'teacher',id:'t',name:'Teacher',studentIds:['one','two']}

test('Arabic article, harakat, bilingual activity names and classroom words work in either language',()=>{
  for (const t of [ar,en]) {
    const programs = programsForSearch(t)
    for (const input of ['كرة القدم','الْكُرَة','football','soccer','كورة']) {
      assert.equal(rankedHits(programs,input)[0]?.route.activity,'football',input)
    }
    assert.equal(rankedHits(programs,'حضانة')[0]?.route.activity,'nursery')
    assert.equal(rankedHits(programs,'القرآن أون لاين')[0]?.route.activity,'online')
    assert.equal(rankedHits(programs,'Quran at the academy')[0]?.route.activity,'onsite')
    assert.equal(rankedHits(programs,'?').length,0)
  }
})
test('explicit game or board searches precede a generic reader keyword',()=>{
  const items: Hit[] = [
    {title:'المصحف',route:{name:'learning'},keywords:'games العاب السبورة'},
    {title:'ألعاب الحفظ',route:{name:'learning',sub:'games'},titles:['Memory games']},
  ]
  for (const query of ['Games','الألعاب','العاب الحفظ']) assert.equal(rankedHits(items,query)[0].route.sub,'games')
})
test('rank the full code first, support Arabic digits and never auto-pick from duplicate codes or names',()=>{
  const students=studentsForSearch(actor,[other,student],ar)
  const exact = rankedHits(students,'a-٠٠١')
  assert.equal(exact.length,2)
  assert.equal(implicitHit(exact,'a-٠٠١')?.route.id,'one')
  assert.equal(implicitHit(rankedHits(students,'هبة'),'هبة'),undefined)
  assert.equal(implicitHit(rankedHits(students,'Heba M'),'Heba M'),undefined)
  assert.equal(implicitHit(rankedHits(students,'محمد هبه'),'محمد هبه')?.route.id,'one')
  const ambiguous=studentsForSearch(actor,[student,{...other,code:'a-۰۰۱'}],en)
  assert.equal(implicitHit(rankedHits(ambiguous,'A-001'),'A-001'),undefined)
  assert.equal(rankedHits(ambiguous,'A001').length,0)
  assert.equal(rankedHits(ambiguous,student.email).length,0)
})
test('person hits require current assignment or branch access and a staff role',()=>{
  const students=[student,{...other,teacherId:'other',branch:'west'},{...student,id:'hidden'}]
  assert.equal(studentsForSearch(actor,students,ar).length,1)
  assert.equal(studentsForSearch({...actor,role:'coordinator',branchScope:'west'},students,en)[0]?.route.id,'two')
  assert.equal(studentsForSearch({...actor,role:'parent'},students,ar).length,0)
  assert.equal(studentsForSearch({...actor,role:'visitor'},students,ar).length,0)
})

test('forgiving names and strict code spelling work together without opening a lookalike code',()=>{
  const rosters = [ar,en].map(t=>studentsForSearch(actor,[
    {...student,code:'ا-001',name:'هِبة أحمد',nameEn:'Héba Ahmed'},
    {...other,code:'أ-0018'},
  ],t))
  for(const rows of rosters){
    const ids=(query:string)=>rankedHits([],query,rows).map(hit=>hit.route.id)
    assert.deepEqual(ids('احمد HEBA'),['one'])
    assert.deepEqual(ids('أ-٠٠١٨ هبه'),['two'])
    assert.deepEqual(ids('ا-۰۰۱'),['one'])
    assert.deepEqual(ids('أ-۰۰۱'),['two'])
    assert.deepEqual(ids('أ001'),[])
    assert.deepEqual(ids('هبة أ-٠٠١٩'),[])
    assert.deepEqual(rankedHits([rows[0]],'أ-001'),[])
    assert.deepEqual(rankedHits([],'',rows),[])
  }
})

test('mixed results preserve stable priority across services, matched students and aliases',()=>{
  const items:Hit[]=[
    {title:'Inbox',route:{name:'messages'},keywords:'Heba'},
    {title:'About Heba',route:{name:'about'}},
    {title:'Heba A',route:{name:'help'}},
    {title:'Heba',route:{name:'settings'}},
  ]
  const rows=studentsForSearch({...actor,studentIds:['one','two','three','four']},[
    student, {...other,nameEn:'Heba'}, {...student,id:'three',code:'HEBA'}, {...other,id:'four'},
  ],en)
  const ranked=rankedHits(items,'heba',rows)
  assert.deepEqual(ranked.map(x=>x.route.id??x.route.name),['three','settings','two','help','about','one','four','messages'])
  assert.deepEqual(ranked,rankedHits([...items,...rows],'heba'))
  assert.equal(implicitHit(ranked,'heba')?.route.id,'three')
  assert.equal(implicitHit([rows[1],...items,rows[3]],'heba'),undefined)
  assert.equal(implicitHit([rows[2],...items,{...rows[3],student:undefined,code:'HEBA'}],'heba'),undefined)
})

test('inactive or mismatched staff cannot find a profile the destination would reject',()=>{
  const teacher={id:actor.id,name:'Teacher',nameEn:'Teacher',active:true,role:'teacher' as const}
  const rows=[student,other]
  assert.equal(studentsForSearch(actor,rows,en,[]).length,2)
  assert.deepEqual(studentsForSearch(actor,rows,en,[{...teacher,active:false}]),[])
  assert.deepEqual(studentsForSearch(actor,rows,en,[{...teacher,role:'coordinator'}]),[])
  const manager={...actor,role:'manager' as const,branchScope:'east',studentIds:['one','two']}
  assert.deepEqual(studentsForSearch(manager,rows,en,[]),[])
  const hits=studentsForSearch(manager,[student,{...other,branch:'west'},{...student,id:'hidden'}],en,
    [{...teacher,role:'manager'}])
  assert.deepEqual(hits.map(hit=>hit.route.id),['one'])
})

test('large rosters rank late matches before paging and consider unseen namesakes when handling Enter',()=>{
  const records=Array.from({length:5000},(_,i)=>({...student,id:String(i),code:'R-'+i}))
  const rows=studentsForSearch({...actor,studentIds:records.map(s=>s.id)},records,ar)
  for(const query of ['Heba محمد','هبه','mohamed']){
    const matches=rankedHits([],query,rows)
    assert.equal(matches.length,records.length)
    assert.equal(matches[4999].route.id,'4999')
    assert.equal(implicitHit(matches,query),undefined)
  }
  const exact=rankedHits([],'r-٤٩٩٩',rows)
  assert.equal(implicitHit(exact,'r-٤٩٩٩')?.route.id,'4999')
  assert.equal(implicitHit([rows[0],...programsForSearch(ar),...programsForSearch(en),
    ...programsForSearch(ar),rows[4999]],'Heba'),undefined)
})

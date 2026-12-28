import { linkSync, lstatSync, mkdtempDisposableSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import type { Academy, Entry, Lesson, Mutation, Subscription } from '../src/core/types.ts'
import { attended, noQuranScores, quranKeys } from '../src/core/assessment.ts'
import { lessonStart } from '../src/core/lessonTime.ts'
import { digits } from '../src/core/time.ts'
import { minutes, validSlot } from '../src/faculty/calendar.ts'
import { canonical } from './auth.ts'
import { finishBackupCopy, inspectBackup } from './backup.ts'
import { check } from './errors.ts'
import { checkStandalonePath, Store } from './store.ts'
import { checkRubric, id, isRecord, object } from './validation.ts'

export const format = 'awtad-academy/v1'
const tables = ['people','students','lessons','evaluations','plan','subscriptions','availability'] as const
type Table = typeof tables[number]
type Dataset = { [K in Exclude<Table,'availability'>]: Academy[K] } & {availability:Entry[]}
const maxRows = 100_000

/** All diagnostics identify the source table and one-based record, never a child's data. */
function parseTable<K extends Table>(input: Record<string,unknown>, table: K, stamp: string): Dataset[K] {
  const raw = input[table] ?? []
  check(Array.isArray(raw) && raw.length<=maxRows && input[table]!==null, table+': expected an array of up to 100000 rows.')
  const ids=new Set<string>()
  return raw.map((row,index)=>{
    const at=table+'['+(index+1)+'] '
    check(object(row) && id(row.id), at+'check the record ID.')
    check(!ids.has(row.id), at+'duplicate ID.')
    ids.add(row.id)
    if (table==='availability') {
      check(Object.keys(row).every(k=>['id','teacherId','day','time','duration','active'].includes(k)) &&
        id(row.teacherId) && typeof row.day==='number' && Number.isInteger(row.day) && typeof row.time==='string' &&
        typeof row.duration==='number' && Number.isInteger(row.duration) && typeof row.active==='boolean',at+'invalid opening fields.')
      const entry:Entry={id:row.id,kind:'slot',staffId:row.teacherId,authorId:row.teacherId,createdAt:stamp,
        fields:{day:String(row.day),time:row.time,duration:String(row.duration),active:row.active?'1':'0'}}
      check(isRecord('entries',entry) && validSlot(entry.fields),at+'check weekday, time and duration.')
      return entry
    }
    let record:unknown=row
    if (table==='evaluations') {
      const legacy=quranKeys.filter(k=>Object.hasOwn(row,k))
      check(!legacy.length || legacy.length===quranKeys.length,at+'provide all legacy grades or use quran.')
      record={...noQuranScores, ...row}
    }
    check(isRecord(table,record), at+'invalid or unknown field. Check required columns, data type, dates and limits.')
    if (table==='students') check(!Object.hasOwn(row,'avatar'),at+'do not import profile images.')
    return record
  }) as Dataset[K]
}

type Interval = {group:string;from:number;to:number;row:number}
function uniqueTimes(rows:Interval[],table:Table) {
  rows.sort((a,b)=> (a.group<b.group?-1:a.group>b.group?1:0) || a.from-b.from)
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1], b=rows[i]
    check(a.group!==b.group || b.from>=a.to, table+'['+b.row+'] overlaps row '+a.row+'.')
  }
}
function bookings(lesson:Lesson,index:number):Interval[] {
  if(lesson.status==='cancelled') return []
  // Compare elapsed minutes, including lessons that span a clock change.
  const from=lessonStart(lesson)/60000
  check(Number.isFinite(from),'lessons['+(index+1)+'] skipped or repeated Cairo time. Verify the start with the office before importing.')
  return ['teacher/'+lesson.teacherId,...lesson.studentIds.map(s=>'student/'+s)]
    .map(group=>({group,from,to:from+lesson.duration,row:index+1}))
}
function term(row:Subscription,index:number):Interval[] {
  if(row.status==='expired') return []
  return [{group:row.studentId+'/'+row.activity,from:Date.parse(row.start),to:Date.parse(row.end)+86400000,row:index+1}]
}

export function prepareSchool(input: unknown, stamp=new Date().toISOString()):Dataset {
  check(object(input) && input.format===format && Object.keys(input).every(k=>k==='format'||tables.some(t=>t===k)),
    'Use awtad-academy/v1 with the documented tables only. Do not include accounts or secrets.')
  const data=Object.fromEntries(tables.map(table=>[table,parseTable(input,table,stamp)])) as Dataset
  const {people,students,lessons,evaluations,subscriptions,availability,plan}=data
  check(people.length && students.length,'Include staff and students for a new academy.')
  const teachers=new Set(people.filter(p=>p.active && p.role==='teacher').map(p=>p.id))
  const peopleIds=new Set(people.map(p=>p.id))
  const children=new Map(students.map(s=>[s.id,s]))
  const codes=new Set<string>()
  students.forEach((s,i)=>{
    const at='students['+(i+1)+'] '
    const code=digits(canonical(s.code))
    check(!peopleIds.has(s.id),at+'ID is already used by staff.')
    check(!codes.has(code),at+'duplicate student code.')
    check(teachers.has(s.teacherId),at+'choose an active teacher.')
    codes.add(code)
  })
  const classes=new Map(lessons.map(l=>[l.id,l]))
  lessons.forEach((l,i)=>{
    const at='lessons['+(i+1)+'] '
    check(teachers.has(l.teacherId),at+'choose an active teacher.')
    check(l.studentIds.every(s=>children.get(s)?.teacherId===l.teacherId),at+'student missing or assigned to a different teacher.')
    check(!l.season,at+'leave seasonal status to the calendar planner.')
    check(l.activity==='online' || !(l.meetingUrl || l.browserUrl || l.meetingId),at+'use meeting details only for online lessons.')
  })
  uniqueTimes(lessons.flatMap(bookings),'lessons')
  const pairs=new Set<string>()
  evaluations.forEach((e,i)=>{
    const at='evaluations['+(i+1)+'] '
    const l=classes.get(e.lessonId), key=e.studentId+'/'+e.lessonId
    check(l && l.status!=='cancelled' && l.teacherId===e.teacherId && l.studentIds.includes(e.studentId),
      at+'check lesson, teacher and student.')
    check(!pairs.has(key),at+'duplicate assessment for this student and lesson.')
    pairs.add(key)
    // The compatibility zeros added by parseTable are not entered scores.
    // Only a Quran lesson needs an empty detailed rubric to retain that distinction.
    const original=(input.evaluations as object[])[i]
    if (attended(e.attendance) && !e.quran && !e.football && !Object.hasOwn(original,'memorization')) {
      check(!e.published || e.schoolPercent!==undefined,at+'missing grades for published attendance.')
      if (l.activity!=='football') e.quran={}
    }
    check(!e.published || l.status==='complete',at+'published assessments require a completed lesson.')
    check(e.schoolPercent===undefined || e.published && attended(e.attendance),at+'only publish percentages for attended lessons.')
    try { checkRubric(e,l.activity) } catch { check(false,at+'check attendance, program and grades.') }
  })
  plan.forEach((row,i)=>check(children.has(row.studentId),'plan['+(i+1)+'] student not found.'))
  subscriptions.forEach((row,i)=>check(children.has(row.studentId) && row.start<=row.end,
    'subscriptions['+(i+1)+'] check student and date range.'))
  uniqueTimes(subscriptions.flatMap(term),'subscriptions')
  uniqueTimes(availability.flatMap((e,i)=>{
    check(teachers.has(e.staffId!), 'availability['+(i+1)+'] choose an active teacher.')
    const from=minutes(e.fields.time)
    return e.fields.active==='1' ? [{group:e.staffId+'/'+e.fields.day,from,to:from+Number(e.fields.duration),row:i+1}] : []
  }),'availability')
  return data
}

function writeInitial(store: Store, data:Dataset) {
  return store.transaction(()=>{
    check(store.revision()===0 && !store.db.prepare('SELECT 1 FROM records LIMIT 1').get() &&
      !store.db.prepare('SELECT 1 FROM accounts LIMIT 1').get(), 'Use a fresh database only.')
    for(const table of tables) {
      const collection=table==='availability'?'entries':table
      for(const record of data[table]) store.write({collection,record} as Mutation)
    }
    store.bump()
    store.audit(null,'school.import.v1')
    return {format,counts:Object.fromEntries(tables.map(k=>[k,data[k].length])),revision:store.revision(),accounts:0}
  })
}

// A check and an import use the same relational checks and SQLite transaction.
// The CLI never opens AWTAD_DB. Destinations appear only after integrity checks.
export function importSchool(input:unknown, destination?:string) {
  const data=prepareSchool(input)
  if(destination===undefined) {
    const store=new Store(':memory:')
    try { return writeInitial(store,data) } finally { store.close() }
  }
  check(isAbsolute(destination) && /\.sqlite$/i.test(destination),'Choose a new absolute .sqlite path on a private local disk.')
  checkStandalonePath(destination)
  check(!lstatSync(destination,{throwIfNoEntry:false}),'Destination exists. Use a new database filename.')
  using scratch=mkdtempDisposableSync(join(dirname(destination),'.awtad-import-'))
  const path=join(scratch.path,'school.sqlite')
  const store=new Store(path,{create:true})
  let summary
  try {
    summary=writeInitial(store,data)
    finishBackupCopy(store)
  } finally { store.close() }
  const info=inspectBackup(path)
  check(info.accounts===0 && info.students===data.students.length && info.revision===summary.revision,'Import verification failed.')
  checkStandalonePath(destination)
  linkSync(path,destination)
  return summary
}

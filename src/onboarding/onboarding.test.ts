import assert from 'node:assert/strict'
import {test} from 'node:test'
import {strToU8, zipSync} from 'fflate'
import type {Academy, Entry} from '../core/types'
import {balanceIssue, openings, openingFields} from '../balance/model'
import {plusDays, today} from '../core/time'
import {emptyAcademy} from '../core/seed'
import {alphabet, groupCode, passwordIssue, readCode} from './activation'
import type {Invite} from './client'
import {detect, eitherOrder, nameKey, phoneKey, readActivity, readDay, readRole, studentRows, teamRows, templateSheets, whatsappNumber} from './columns'
import {demoAccounts, planImport, type AccountInfo, type Answer, type ImportInput, type PastLink} from './plan'
import {inviteMessage, noteText, questionChoices, questionText} from './text'
import {readPasted, readWorkbook, SheetError, writeWorkbook} from './xlsx'

let serial = 0
const make = {id:(prefix:string) => prefix+'-'+ ++serial, author:'m1', now:'2027-01-01T00:00:00.000Z'}
const school = ():Academy => ({...emptyAcademy(),revision:1,people:[
  {id:'m1',name:'مدير',nameEn:'',role:'manager',active:true},{id:'t1',name:'محمد سعيد',nameEn:'',role:'teacher',active:true}]})
const plan = (students:Omit<ImportInput['students'][number],'row'>[],data=school(),accounts:AccountInfo[]=[],team:ImportInput['team']=[]) =>
  planImport({students:students.map((s,i) => ({row:i+2,...s})),team,defaults:{activity:'online'}},data,accounts,make)
const child = {student:'يوسف أحمد',guardian:'أحمد علي',phone:'01000000001',teacher:'أ. محمد سعيد'}
/** What the server stores after an import, to check a second upload. */
function saved(data:Academy,result:ReturnType<typeof plan>,accounts:AccountInfo[]=[]) {
  const filled = new Map(result.filled.map(s => [s.id,s]))
  return {
    data:{...data,people:[...data.people,...result.people],students:[...data.students.map(s => filled.get(s.id) ?? s),...result.students],
      subscriptions:[...data.subscriptions,...result.subscriptions],entries:[...data.entries,...result.balances]},
    accounts:[...accounts.map(a => ({...a,studentIds:[...a.studentIds,...result.links.filter(l => l.account===a.id).map(l => l.student)]})),
      ...result.accounts.map(a => ({...a,enabled:true,active:false}))],
  }
}

test('the template survives a round trip and is recognised without mapping',() => {
  const sheets = readWorkbook(writeWorkbook(templateSheets(true)))
  assert.deepEqual(sheets.map(s => s.name),['الطلاب','الفريق'])
  const found = detect(sheets)
  assert.equal(Object.keys(found.students!.map).length,16)
  assert.deepEqual(studentRows(found)[0],{row:2,student:'يوسف أحمد (مثال)',guardian:'أحمد علي (مثال)',phone:'01000000001',teacher:'محمد سعيد (مثال)',
    activity:'أونلاين',level:'المستوى الأول',age:'9',start:'2027-01-01',end:'2027-01-31',sessions:'8',owes:'350'})
  assert.equal(teamRows(found).length,3)
  const result = planImport({students:studentRows(found),team:teamRows(found)},school(),[],make)
  assert.deepEqual(result.problems,[])
  assert.deepEqual(result.counts,{students:3,guardians:2,staff:3,staffAccounts:3,subscriptions:2,balances:2,links:0})
  assert.deepEqual(result.accounts.find(a => a.code==='01000000001')?.studentIds.length,2)
  assert.deepEqual(result.balances.map(e => [e.fields.side,e.fields.amount]),[['due','35000'],['credit','10000']])
  // The blank template has headings only.
  assert.deepEqual(studentRows(detect(readWorkbook(writeWorkbook(templateSheets())))),[])
})

test('real Excel cells: shared strings, dates, lost zeros, prefixes, formulas and hidden sheets',() => {
  const xml = (body:string) => strToU8('<?xml version="1.0"?>'+body)
  const bytes = zipSync({
    'xl/workbook.xml':xml('<x:workbook><x:sheets><x:sheet name="سر" state="hidden" r:id="r2"/><x:sheet name="2027 &amp; new" state="visible" r:id="r1"/></x:sheets></x:workbook>'),
    'xl/_rels/workbook.xml.rels':xml('<Relationships><Relationship Id="r1" Target="/xl/worksheets/a.xml"/><Relationship Id="r2" Target="worksheets/b.xml"/></Relationships>'),
    'xl/sharedStrings.xml':xml('<sst><si><t>الطالب</t></si><si><r><t>رقم </t></r><r><t>الواتس</t></r><rPh><t>no</t></rPh></si><si><t>بداية الاشتراك</t></si><si><t>A&#x20;&lt;B&gt;</t></si></sst>'),
    'xl/styles.xml':xml('<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/><numFmt numFmtId="171" formatCode="0&quot; day&quot;"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>'),
    'xl/worksheets/a.xml':xml('<x:worksheet><x:sheetData><x:row r="3"><x:c r="B3" t="s"><x:v>0</x:v></x:c><x:c r="C3" t="s"><x:v>1</x:v></x:c><x:c r="D3" t="s"><x:v>2</x:v></x:c></x:row>'+
      '<x:row r="5"><x:c r="B5" t="s"><x:v>3</x:v></x:c><x:c r="C5"><x:v>1.000000001E9</x:v></x:c><x:c r="D5" s="1"><x:f>TODAY()</x:f><x:v>46388</x:v></x:c><x:c r="E5" s="2"><x:v>0.1</x:v></x:c></x:row></x:sheetData></x:worksheet>'),
    'xl/worksheets/b.xml':xml('<worksheet><sheetData/></worksheet>'),
  })
  const sheets = readWorkbook(bytes)
  assert.deepEqual(sheets.map(s => s.name),['2027 & new'])
  assert.deepEqual(studentRows(detect(sheets)),[{row:5,student:'A <B>',phone:'1000000001',start:'2027-01-01'}])
  assert.equal(sheets[0].rows[4][4],'0.1')
  assert.equal(phoneKey('1000000001'),'01000000001')
})

test('files we cannot read fail with a reason, and huge ones are refused before unpacking',() => {
  const reason = (run:() => unknown) => {try {run()} catch (e) {return e instanceof SheetError ? e.reason : String(e)}}
  assert.equal(reason(() => readWorkbook(new Uint8Array([0xd0,0xcf,0x11,0xe0]))),'locked')
  assert.equal(reason(() => readWorkbook(strToU8('name,phone'))),'format')
  assert.equal(reason(() => readWorkbook(strToU8('PK broken'))),'format')
  assert.equal(reason(() => readWorkbook(zipSync({'word/document.xml':strToU8('<a/>')}))),'format')
  assert.equal(reason(() => readWorkbook(zipSync({'xl/workbook.xml':strToU8('<a/>'),'xl/sharedStrings.xml':new Uint8Array(49*1024*1024)}))),'size')
  assert.equal(detect(readPasted('hello\nworld')).students,undefined)
})

test('pasted tables and other headings are understood',() => {
  const found = detect(readPasted('كشف طلاب يناير\t\t\n\nاسم الطالبة\tرقم التليفون\tالمحفظ\tالمتبقى\n"سارة\nعلي"\t+20 100 000 0002\tمحمد سعيد\t1,500\n\t\t\t\n'))
  assert.deepEqual(studentRows(found),[{row:4,student:'سارة\nعلي',phone:'+20 100 000 0002',teacher:'محمد سعيد',owes:'1,500'}])
  const result = plan(studentRows(found))
  assert.deepEqual(result.problems,[])
  assert.equal(result.students[0].name,'سارة علي')
  assert.equal(result.balances[0].fields.amount,'150000')
  assert.equal(detect(readPasted('Student,Phone\nAli,01000000009')).students?.map.phone,1)
})

test('spelling helpers',() => {
  for (const raw of ['01000000001','1000000001','+201000000001','00201000000001','٠١٠٠٠٠٠٠٠٠١','0100 000-0001','201000000001']) assert.equal(phoneKey(raw),'01000000001',raw)
  assert.equal(phoneKey('00966501234567'),'+966501234567')
  assert.equal(phoneKey('966501234567'),'+966501234567')
  assert.equal(phoneKey('0227350000'),'0227350000')
  for (const raw of ['','123','abc','0100000000a','01000000001 / 01000000002']) assert.equal(phoneKey(raw),undefined,raw)
  assert.equal(whatsappNumber('01000000001'),'201000000001')
  assert.equal(whatsappNumber('+966501234567'),'966501234567')
  assert.equal(whatsappNumber('0227350000'),undefined)
  assert.equal(nameKey('أ/ محمد  سعيد'),nameKey('الأستاذ محمد سعيد'))
  assert.notEqual(nameKey('أحمد'),nameKey('حمد'))
  assert.deepEqual(['زووم أونلاين','كرة القدم','حلقة بالفرع','شطرنج'].map(readActivity),['online','football','onsite',undefined])
  assert.deepEqual(['محفظة','سكرتارية','مدير الفرع','بواب'].map(readRole),['teacher','coordinator','manager',undefined])
  assert.deepEqual(['31/1/2027','2027-1-5','2027-02-30','5'].map(readDay),['2027-01-31','2027-01-05',undefined,undefined])
})

test('uploading the same file again adds nobody, and a corrected file only adds what is new',() => {
  const term = {start:today(),end:plusDays(today(),27),sessions:'8'}
  const rows:Omit<ImportInput['students'][number],'row'>[] = [{...child,...term,owes:'350'},{...child,student:'مريم أحمد'},{student:'عمر خالد',teacher:'محمد سعيد'},{...child,student:'خطأ',phone:'0100'}]
  const first = plan(rows)
  assert.deepEqual(first.rows.map(r => r.state),['new','new','new','error'])
  assert.deepEqual(first.problems.map(n => [n.row,n.code]),[[5,'phone']])
  assert.deepEqual(first.concerns.map(n => [n.row,n.code]),[[4,'noPhone']])
  assert.equal(first.accounts.length,1)
  const once = saved(school(),first)
  const again = plan(rows,once.data,once.accounts)
  assert.deepEqual(again.rows.map(r => r.state),['existing','existing','existing','error'])
  assert.deepEqual(again.counts,{students:0,guardians:0,staff:0,staffAccounts:0,subscriptions:0,balances:0,links:0})
  // Add a phone for a child who had none, fix the wrong one, and change a balance.
  rows[2] = {...rows[2],phone:'01000000002'}; rows[3] = {...rows[3],phone:'01000000001'}; rows[0].owes = '400'
  const fixed = plan(rows,once.data,once.accounts)
  assert.deepEqual(fixed.rows.map(r => r.state),['existing','existing','update','new'])
  assert.equal(fixed.filled[0].phone,'01000000002')
  assert.deepEqual(fixed.links.length,1)
  assert.deepEqual(fixed.concerns.map(n => n.code),['balanceKept'])
  const twice = saved(once.data,fixed,once.accounts)
  assert.ok(plan(rows,twice.data,twice.accounts).rows.every(r => r.state==='existing'))
  // On a demo device the same upload is recognised without any accounts.
  assert.ok(plan(rows,twice.data,demoAccounts(twice.data)).rows.every(r => r.state==='existing'))
  // The planner must not edit the list the caller still uses.
  assert.equal(once.accounts[0].studentIds.length,2)
})

test('ambiguous or unsafe rows are held back and explained',() => {
  const data = school()
  data.people.push({id:'t2',name:'محمد سعيد',nameEn:'',role:'teacher',active:true})
  data.students.push({id:'s1',name:'سلمى',nameEn:'',code:'S1001',email:'',teacherId:'t1',activity:'online',branch:'',level:''})
  const codes = (row:Partial<typeof child>&Record<string,string>,accounts:AccountInfo[]=[]) => plan([{...child,teacher:'معلم جديد',...row}],data,accounts).problems.map(n => n.code)
  assert.deepEqual(codes({teacher:'محمد سعيد'}),['teacherTwice'])
  assert.deepEqual(codes({code:'s1001'}),['codeUsed'])
  assert.deepEqual(codes({owes:'10',credit:'5'}),['bothSides'])
  assert.deepEqual(codes({owes:'عشرة'}),['amount'])
  assert.deepEqual(codes({owes:'0',credit:'-'}),[])
  assert.deepEqual(codes({currency:'EUR'}),['currency'])
  assert.deepEqual(codes({start:'2027-02-01',end:'2027-01-01',sessions:'4'}),['dates'])
  assert.deepEqual(codes({start:'2027-01-01',end:'2027-02-01'}),['sessions'])
  assert.deepEqual(codes({student:'\u202eabc'}),['student'])
  assert.deepEqual(codes({},[{id:'p',role:'parent',code:'01000000001',name:'أحمد',enabled:false,active:true,studentIds:[]}]),['accountOff'])
  assert.deepEqual(plan([{...child},{...child}]).problems.map(n => [n.row,n.code]),[[3,'repeated']])
  const names = plan([{...child},{...child,student:'منى',guardian:'سمير فؤاد'}])
  assert.deepEqual(names.concerns.map(n => n.code),['twoNames'])
  assert.equal(names.accounts.length,1)
  const team = plan([],school(),[],[{row:2,name:'مدير تاني',role:'مدير',phone:'01000000003'},{row:3,name:'سارة',role:'بواب'},{row:4,name:'هدى',role:'إداري',phone:'01000000003'},{row:5,name:'علي',role:'مدير',phone:'01000000003'}])
  assert.deepEqual(team.problems.map(n => [n.row,n.code]),[[3,'role'],[5,'phoneUsed']])
  assert.deepEqual(team.concerns.map(n => n.code),['manager'])
  for (const n of [...team.problems,...names.concerns]) assert.ok(noteText(n,a => a) && noteText(n,(_,e) => e))
})

test('activation codes survive a pasted message, and never stay in the address bar',context => {
  const native = require.resolve('react-native'), previous = require.cache[native]
  require.cache[native] = {id:native,filename:native,loaded:true,exports:{Platform:{OS:'test'}}} as NodeModule
  context.after(() => {if (previous) require.cache[native] = previous; else delete require.cache[native]})
  const {parsePublicLink,sharePath} = require('../core/navigation') as typeof import('../core/navigation')
  const secret = 'ABCDEFGHJKMN', shown = groupCode(secret)
  assert.equal(shown,'ABCD-EFGH-JKMN')
  assert.ok([...secret].every(letter => alphabet.includes(letter)))
  const invite:Invite = {accountId:'a',role:'parent',name:'أحمد',login:'01000000001',phone:'01000000001',secret,expires:'2027-01-15T00:00:00.000Z',students:['يوسف','مريم']}
  const message = inviteMessage(invite,'https://example.test/app/#login')
  assert.match(message,/https:\/\/example\.test\/app\/#activate\/ABCD-EFGH-JKMN\n/)
  for (const text of [message,shown,shown.toLowerCase(),secret,' abcd efgh jkmn ',inviteMessage(invite,undefined)]) assert.equal(readCode(text),secret,text)
  for (const text of ['','ABCD-EFGH','ABCD-EFGH-JKM0','ABCD-EFGH-JKMNP']) assert.equal(readCode(text),undefined,text)
  const route = parsePublicLink('#activate/'+shown)
  assert.deepEqual(route,{name:'activate',sub:shown})
  assert.equal(sharePath(route!),'#activate')
  assert.deepEqual(parsePublicLink('awtad://activate/'+shown),route)
})

test('passwords: short, common and personal ones are refused',() => {
  assert.equal(passwordIssue('نحب القرآن 7','parent'),undefined)
  assert.equal(passwordIssue('short','parent'),'short')
  assert.equal(passwordIssue('blue river 7','manager'),'short')
  assert.equal(passwordIssue('blue river seven 7','manager'),undefined)
  for (const easy of ['12345678','aaaaaaaa','password2027','٠١٢٣٤٥٦٧٨٩']) assert.equal(passwordIssue(easy,'teacher'),'simple',easy)
  assert.equal(passwordIssue('ali01000000001','parent',['01000000001']),'personal')
  assert.equal(passwordIssue('x'.repeat(257),'parent'),'long')
})

test('a previous balance is append-only and settles exactly',() => {
  const data = school()
  data.students.push({id:'s1',name:'سلمى',nameEn:'',code:'S1',email:'',teacherId:'t1',activity:'online',branch:'A',level:''})
  const manager = {id:'m1',role:'manager' as const,name:'',studentIds:['s1']}, office = {...manager,id:'a1',role:'coordinator' as const}
  const entry = (id:string,fields:Entry['fields']):Entry => ({id,kind:'balance',authorId:'m1',studentId:'s1',createdAt:make.now,fields})
  const add = (actor:Parameters<typeof balanceIssue>[0],row:Entry,old?:Entry) => {
    const after = {...data,entries:[...data.entries.filter(e => e.id!==row.id),row]}
    const issue = balanceIssue(actor,row,old,data,after)
    if (!issue) data.entries = after.entries
    return issue
  }
  const opening = entry('o',openingFields('due','35000','EGP',today()))
  const pay = (id:string,amount:string) => entry(id,{type:'settlement',status:'posted',openingId:'o',amount,currency:'EGP',date:today()})
  assert.equal(add(office,opening),'denied')
  assert.equal(add({...manager,role:'parent'},opening),'denied')
  assert.equal(add(manager,opening),undefined)
  assert.equal(add(manager,entry('o2',opening.fields)),'duplicate')
  assert.equal(add(office,pay('p1','20000')),undefined)
  assert.equal(add(office,pay('p2','15001')),'amount')
  assert.equal(add(office,pay('p2','15000')),undefined)
  assert.equal(openings(data,'s1')[0].remaining,BigInt(0))
  const cancel = (row:Entry,response:string) => ({...row,fields:{...row.fields,status:'void',response,reviewerId:'m1'}})
  assert.equal(add(manager,cancel(opening,'خطأ'),opening),'amount')
  const last = data.entries.find(e => e.id==='p2')!
  assert.equal(add(office,cancel(last,'خطأ'),last),'denied')
  assert.equal(add(manager,cancel(last,' '),last),'reason')
  assert.equal(add(manager,{...cancel(last,'خطأ'),fields:{...cancel(last,'خطأ').fields,amount:'1'}},last),'denied')
  assert.equal(add(manager,cancel(last,'خطأ'),last),undefined)
  assert.equal(openings(data,'s1')[0].remaining,BigInt(15000))
  assert.equal(add({...office,branchScope:'B',studentIds:[]},pay('p3','1')),'denied')
})

/** One family already imported, then changed in the app. */
function changed(edit:(state:{data:Academy; accounts:AccountInfo[]})=>void,rows=[child]) {
  const state = saved(school(),plan(rows))
  edit(state)
  return state
}
type Reply = Omit<Answer,'about'>
const again = (state:{data:Academy; accounts:AccountInfo[]},rows:Parameters<typeof plan>[0],past:PastLink[]=[],replies:Reply[]=[]) => {
  const run = (answers:Answer[]) => planImport({students:rows.map((s,i) => ({row:i+2,...s})),team:[],defaults:{activity:'online'},answers},state.data,state.accounts,make,past)
  // Answer like the screen does: each reply belongs to the question that was shown.
  let result = run([])
  for (const answers:Answer[] = [];;) {
    const next = replies.flatMap(r => result.questions.filter(q => q.row===r.row && q.code===r.code && !answers.some(a => a.row===r.row && a.code===r.code)).map(q => ({...r,about:q.about})))
    if (!next.length) return result
    result = run(answers.concat(next)); answers.push(...next)
  }
}
const asked = (result:ReturnType<typeof plan>) => result.questions.map(q => [q.row,q.code,q.choice])
const nothing = {students:0,guardians:0,staff:0,staffAccounts:0,subscriptions:0,balances:0,links:0}

test('a number changed in the app: the old file never opens a second account by itself',() => {
  const both = [child,{...child,student:'مريم أحمد'}]
  const past = (state:ReturnType<typeof changed>):PastLink[] => state.data.students.map(s => ({account:state.accounts[0].id,student:s.id,code:'01000000001'}))
  for (const contact of ['01000000001','01000000009']) { // with a stale and a current contact number
    const state = changed(({data,accounts}) => {accounts[0].code = '01000000009'; data.students.forEach(s => {s.phone = contact})},both)
    const kept = again(state,both,past(state))
    assert.deepEqual(asked(kept),[[2,'otherNumber','keep'],[3,'otherNumber','keep']])
    assert.deepEqual([kept.counts,kept.accounts,kept.links,kept.filled],[nothing,[],[],[]])
    // Only a written answer adds the number, once, for exactly the rows that were answered.
    const added = again(state,both,past(state),[{row:3,code:'otherNumber',choice:'add'}])
    assert.deepEqual(added.accounts.map(a => [a.code,a.studentIds]),[['01000000001',[state.data.students[1].id]]])
    assert.deepEqual(again(state,both,past(state),[{row:3,code:'oldNumber',choice:'add'},{row:9,code:'otherNumber',choice:'add'}]).accounts,[])
    // A new brother with the old number is not given a separate account either.
    const brother = [{...child,student:'سليم أحمد'}]
    const waiting = again(state,brother,past(state))
    assert.deepEqual([asked(waiting),waiting.rows[0].state,waiting.counts],[[[2,'oldNumber',undefined]],'ask',nothing])
    const joined = again(state,brother,past(state),[{row:2,code:'oldNumber',choice:state.accounts[0].id}])
    assert.deepEqual([joined.links.length,joined.accounts.length,joined.students[0].phone],[1,0,'01000000009'])
    assert.equal(again(state,brother,past(state),[{row:2,code:'oldNumber',choice:'add'}]).accounts.length,1)
  }
})

test('a second guardian, an unlinked one and a sibling account are never connected silently',() => {
  const mother = {...child,code:'S1001',phone:'01000000002',guardian:'منى سمير'}
  const state = changed(() => {})
  assert.deepEqual(asked(again(state,[mother])),[[2,'otherNumber','keep']])
  assert.equal(again(state,[mother],[],[{row:2,code:'otherNumber',choice:'add'}]).accounts[0].name,'منى سمير')
  // Unlinked in the app, for example after a separation. The same file must not bring the link back.
  const removed = changed(({accounts}) => {accounts[0].studentIds = []})
  const past = [{account:removed.accounts[0].id,student:removed.data.students[0].id,code:'01000000001'}]
  assert.deepEqual([asked(again(removed,[child],past)),again(removed,[child],past).links],[[[2,'removed','keep']],[]])
  assert.equal(again(removed,[child],past,[{row:2,code:'removed',choice:'add'}]).links.length,1)
  // An account that was turned off stays off, without blocking its other rows.
  const off = changed(({accounts}) => {accounts[0].enabled = false})
  assert.deepEqual([again(off,[{...child,owes:'50'}]).problems,again(off,[{...child,owes:'50'}]).balances.length],[[],1])
  assert.deepEqual(again(off,[{...child,student:'أخ جديد'}]).problems.map(n => n.code),['accountOff'])
})

test('an edited name, number or code does not create the same student twice',() => {
  const id = (state:ReturnType<typeof changed>) => state.data.students[0].id
  // The number was corrected in the file only.
  const state = changed(() => {}), corrected = {...child,phone:'01000000005'}
  const first = again(state,[corrected])
  assert.deepEqual([asked(first),first.counts,first.rows[0].state],[[[2,'sameStudent',undefined]],nothing,'ask'])
  const same = again(state,[corrected],[],[{row:2,code:'sameStudent',choice:id(state)}])
  assert.deepEqual([asked(same),same.counts],[[[2,'sameStudent',id(state)],[2,'otherNumber','keep']],nothing])
  assert.equal(again(state,[corrected],[],[{row:2,code:'sameStudent',choice:'new'}]).students.length,1)
  assert.equal(again(state,[corrected],[],[{row:2,code:'sameStudent',choice:'someone'}]).students.length,0)
  // If that student is on another row, this one is plainly somebody else.
  assert.deepEqual([again(state,[child,corrected]).students.length,asked(again(state,[child,corrected]))],[1,[]])
  // The name was corrected in the app.
  for (const name of ['يوسف أحمد علي','يوسف احمد السيد','يوسق أحمد']) {
    const renamed = changed(({data}) => {data.students[0].name = name})
    assert.deepEqual(asked(again(renamed,[child])),[[2,'sameStudent',undefined]],name)
  }
  assert.deepEqual(asked(again(state,[{...child,student:'سلمى أحمد'}])),[])
  // Codes were added to the file later.
  const coded = again(state,[{...child,code:'A-7'}])
  assert.deepEqual([coded.counts,coded.concerns.map(n => [n.code,n.other])],[nothing,[['codeKept','S1001']]])
  // A file of balances without the phone column.
  const {phone:_,guardian:__,...short} = child
  const partial = again(state,[{...short,owes:'80'}])
  assert.deepEqual([partial.students.length,partial.balances.length,partial.concerns.map(n => n.code)],[0,1,['byName']])
  assert.deepEqual(asked(again(state,[{...short,teacher:'معلم آخر'}])),[[2,'sameStudent',undefined]])
  // The first phone for a namesake with another teacher could belong to another child.
  const bare = changed(({data,accounts}) => {delete data.students[0].phone; accounts.length = 0})
  assert.deepEqual([asked(again(bare,[child])),again(bare,[child]).counts.guardians],[[],1])
  assert.deepEqual(asked(again(bare,[{...child,teacher:'معلم آخر'}])),[[2,'sameStudent',undefined]])
})

test('staff who left, moved number or changed details are explained',() => {
  const state = changed(({data}) => {data.people[1].active = false})
  assert.deepEqual(again(state,[{...child,student:'طالب جديد',phone:'01000000008'}]).problems.map(n => n.code),['staffOff'])
  const team = (person:Partial<AccountInfo>,active=true) => planImport({students:[],team:[{row:2,name:'محمد سعيد',role:'معلم',phone:'01000000003'}]},
    {...school(),people:school().people.map(p => ({...p,active:p.role==='manager' || active}))},
    [{id:'t1',role:'teacher',code:'01000000003',name:'محمد سعيد',enabled:true,active:true,studentIds:[],...person}],make)
  assert.deepEqual([team({},false).problems.map(n => n.code),team({},false).people],[['staffOff'],[]])
  assert.deepEqual([team({code:'01000000004'}).concerns.map(n => n.code),team({code:'01000000004'}).accounts],[['staffNumber'],[]])
  const moved = changed(({data}) => {data.people.push({id:'t2',name:'كريم',nameEn:'',role:'teacher',active:true}); data.students[0].teacherId = 't2'})
  const kept = again(moved,[{...child,level:'الثاني'}])
  assert.deepEqual([kept.counts,kept.concerns.map(n => [n.code,n.value,n.other])],[nothing,[['kept','1','teacher,level']]])
  const {questions} = again(changed(() => {}),[{...child,phone:'01000000005'}])
  for (const pick of [(a:string) => a,(_:string,e:string) => e]) {
    for (const code of ['sameStudent','oldNumber','otherNumber','removed'] as const) {
      const q = {...questions[0],code}
      assert.ok(questionText(q,pick).title && questionText(q,pick).detail && questionChoices(q,pick).every(([,label]) => label))
    }
    assert.ok(noteText(kept.concerns[0],pick))
  }
})

test('a mistyped code or a shared name never moves money or access to another child',() => {
  const state = changed(({data}) => {data.students[0].name = 'علي'; data.students[0].code = 'P01'})
  state.data.students.push({...state.data.students[0],id:'p02',name:'علي حسن',code:'P02',phone:'01000000007'})
  const row = {student:'علي حسن',teacher:'محمد سعيد',owes:'275'}
  assert.deepEqual(again(state,[{...row,code:'P01'}]).problems.map(n => [n.code,n.other]),[['codeUsed','علي']])
  assert.equal(again(state,[{...row,code:'P02'}]).balances[0].studentId,'p02')
  state.data.students[0].code = 'P٠٢' // two spellings of one code in an older school
  assert.deepEqual(again(state,[{...row,code:'P02'}]).problems.map(n => n.code),['codeUsed'])
  // No phone yet, but the branch or age says this is another child.
  const bare = changed(({data,accounts}) => {Object.assign(data.students[0],{phone:undefined,age:6,branch:'الشمال'}); accounts.length = 0})
  for (const other of [{age:'14'},{branch:'الجنوب'}]) assert.deepEqual(asked(again(bare,[{...child,...other,owes:'350'}])),[[2,'sameStudent',undefined]])
  assert.deepEqual(asked(again(bare,[{...child,age:'7',branch:'الشمال'}])),[])
  // A number whose account has no children left is named before a new child is added to it.
  const empty = changed(({accounts}) => {accounts[0].studentIds = []})
  assert.deepEqual(again(empty,[{student:'سارة',teacher:'محمد سعيد',phone:'01000000001'}]).concerns.map(n => n.code),['joins'])
})

test('amounts: separators, currencies and formulas are read exactly or refused',() => {
  const read = (row:Record<string,string>) => {
    const result = plan([{...child,...row}])
    return result.balances[0] ? result.balances[0].fields.amount+result.balances[0].fields.currency : result.problems.map(n => n.code).join() || 'none'
  }
  for (const [typed,saved] of [['1500','150000EGP'],['1,500','150000EGP'],['1,500.50','150050EGP'],['١٬٥٠٠٫٥','150050EGP'],['1 500','150000EGP'],['350 جنيه','35000EGP'],['350 ج.م','35000EGP'],['LE 350','35000EGP'],
    ['$20','2000USD'],['100 USD','10000USD'],['12,50','amount'],['1,2,3','amount'],['1 2','amount'],['1,500 200','amount'],['-5','amount'],['(5)','amount'],['=40+80','formula'],['TRUE','amount'],['0','none'],['-','none']])
    assert.equal(read({owes:typed}),saved,typed)
  assert.equal(read({owes:'$20',currency:'EGP'}),'currency')
  assert.equal(read({owes:'20 EGP',currency:'USD'}),'currency')
  assert.equal(read({credit:'20',currency:'USD'}),'2000USD')
  const xml = (body:string) => strToU8('<?xml version="1.0"?>'+body)
  const book = zipSync({'xl/workbook.xml':xml('<workbook><sheets><sheet name="a" r:id="r1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':xml('<Relationships><Relationship Id="r1" Target="worksheets/a.xml"/></Relationships>'),
    'xl/worksheets/a.xml':xml('<worksheet><sheetData><row r="1"><c r="A1"><f>40+80</f></c><c r="B1"><f>40+80</f><v>120</v></c><c r="C1" t="b"><v>1</v></c><c r="D1"><v>12345678901.23</v></c><c r="E1"><v>0.30000000000000004</v></c></row></sheetData></worksheet>')})
  assert.deepEqual(readWorkbook(book)[0].rows[0],['=40+80','120','TRUE','12345678901.23','0.3'])
})

test('cancelled, corrected and settled balances stay as the manager left them',() => {
  const debt = {...child,owes:'350'}
  const state = saved(school(),plan([debt]))
  const [opening] = state.data.entries
  assert.deepEqual(again(state,[{...debt,currency:'USD'}]).concerns.map(n => n.code),['balanceKept'])
  opening.fields = {...opening.fields,status:'void',response:'خطأ',reviewerId:'m1'}
  const cancelled = again(state,[debt])
  assert.deepEqual([cancelled.balances,cancelled.concerns.map(n => n.code)],[[],['balanceVoid']])
  assert.equal(again(state,[{...debt,owes:'300'}]).balances.length,1) // a corrected figure is new information
})

test('terms already in the app win, and an open renewal is never hidden',() => {
  const term = {start:today(),end:plusDays(today(),27),sessions:'8'}
  const state = saved(school(),plan([{...child,...term}]))
  const [sub] = state.data.subscriptions
  const codes = (row:Record<string,string>) => {const r = again(state,[{...child,...row}]); return [r.subscriptions.length,r.concerns.map(n => n.code).join(),r.problems.length]}
  assert.deepEqual(codes(term),[0,'',0])
  assert.deepEqual(codes({...term,sessions:'12'}),[0,'termKept',0])
  // An overlapping term is left out without losing the rest of the row.
  assert.equal(again(state,[{...child,...term,end:plusDays(today(),20),owes:'75'}]).balances.length,1)
  assert.deepEqual(codes({...term,end:plusDays(today(),20)}),[0,'termKept',0])
  sub.status = 'expired'
  assert.deepEqual(codes({...term,end:plusDays(today(),13),sessions:'4'}),[1,'',0])
  sub.status = 'active'
  // The student moved to another program, and the file does not mention programs.
  state.data.students[0].activity = 'football'
  assert.deepEqual(codes(term),[0,'',0])
  state.data.students[0].activity = 'online'
  assert.ok(eitherOrder('02/03/2027') && !eitherOrder('2027-03-02') && !eitherOrder('13/03/2027') && !eitherOrder('03/03/2027'))
  assert.deepEqual(plan([{...child,start:'02/03/2027',end:'02/05/2027',sessions:'8'}]).concerns.map(n => [n.code,n.other]),[['dayFirst','2027-03-02']])
})

test('headings: the guardian column wins, repeats are reported, and a student sheet is never staff',() => {
  const header = (...cells:string[]) => detect(readPasted(cells.join('\t')+'\nأ\tب\t01000000001\t01000000002'))
  assert.equal(header('Student name','Teacher','Phone','Guardian mobile').students?.map.phone,3)
  assert.equal(header('اسم الطالب','المعلم','الموبايل','موبايل ولي الأمر').students?.map.phone,3)
  assert.deepEqual(header('Student','Teacher','Phone','Phone').students?.twice,['phone'])
  assert.equal(header('Student','Teacher','Phone','Level').students?.twice,undefined)
  const sheet = header('اسم الطالب','المعلم','موبايل ولي الأمر','الوظيفة')
  assert.deepEqual([!!sheet.students,!!sheet.team],[true,false])
  assert.throws(() => readPasted('name,notes\nA,"open\nB,x'),(e:unknown) => e instanceof SheetError && e.reason==='quote')
  for (const raw of ['0227350000','+20227350000','0020 2 27350000','227350000']) assert.equal(phoneKey(raw),'0227350000',raw)
  assert.equal(phoneKey('+966501234567'),'+966501234567'); assert.equal(phoneKey('+213551234567'),'+213551234567')
  assert.equal(phoneKey('+227350000'),'+227350000')
})

test('a teacher whose own row needs fixing is not created again from a student row',() => {
  const people = [...school().people,{id:'t2',name:'كريم فؤاد',nameEn:'',role:'teacher' as const,active:true}]
  const accounts:AccountInfo[] = [{id:'t2',role:'teacher',code:'01000000003',name:'كريم فؤاد',enabled:true,active:true,studentIds:[]}]
  const upload = (name:string) => planImport({students:[{row:2,...child,teacher:name}],team:[{row:2,name,role:'معلم',phone:'01000000003'}],defaults:{activity:'online'}},{...school(),people},accounts,make)
  assert.deepEqual([upload('حسن عمر').problems.map(n => n.code),upload('حسن عمر').people],[['phoneUsed','teacherRow'],[]])
  const longer = upload('كريم فؤاد السيد') // the same person, written in full
  assert.deepEqual([longer.problems,longer.people,longer.students[0].teacherId],[[],[],'t2'])
})

test('an answer belongs to one student and one number, whatever other rows say',() => {
  const numbers = {id:'x',role:'parent' as const,enabled:true,active:true}
  const state = changed(({accounts}) => {accounts[0].code = '01000000009'})
  const past = [{account:state.accounts[0].id,student:state.data.students[0].id,code:'01000000001'}], current = state.accounts[0].id
  const dina = {...child,student:'دينا أحمد'}, nour = {...child,student:'نور أحمد'}
  // Allowing the old number for one child decides nothing for the next row.
  const one = again(state,[child,dina],past,[{row:2,code:'otherNumber',choice:'add'}])
  assert.deepEqual([asked(one),one.rows[1].state,one.accounts[0].studentIds.length],[[[2,'otherNumber','add'],[3,'oldNumber',undefined]],'ask',1])
  const both = again(state,[child,dina],past,[{row:2,code:'otherNumber',choice:'add'},{row:3,code:'oldNumber',choice:current}])
  assert.deepEqual([both.links.map(l => l.account),both.accounts[0].studentIds.length,both.students[0].phone],[[current],1,'01000000009'])
  assert.deepEqual(again(state,[dina,nour],past,[{row:2,code:'oldNumber',choice:'add'}]).rows.map(r => r.state),['new','ask'])
  // A brother already in the school without a guardian is asked about too.
  state.data.students.push({...state.data.students[0],id:'d1',name:'دينا أحمد',code:'D1',phone:undefined})
  assert.deepEqual(asked(again(state,[child,{...dina,code:'D1'}],past)),[[2,'otherNumber','keep'],[3,'oldNumber',undefined]])
  // Two students share a name. Access granted to one never moves to the other.
  const twins = changed(({data,accounts}) => {
    data.students.push({...data.students[0],id:'bb',code:'S2',phone:'01000000002'})
    accounts.push({...numbers,code:'01000000002',name:'ب',studentIds:['bb']})
  })
  const row = [{...child,phone:'01000000003'}], first = twins.data.students[0].id
  const granted = again(twins,row,[],[{row:2,code:'sameStudent',choice:first},{row:2,code:'otherNumber',choice:'add'}])
  assert.deepEqual(granted.accounts[0].studentIds,[first])
  const answers = granted.questions.map(q => ({row:q.row,code:q.code,about:q.about,choice:q.code==='sameStudent' ? 'bb' : q.choice!}))
  const moved = planImport({students:[{row:2,...row[0]}],team:[],defaults:{activity:'online'},answers},twins.data,twins.accounts,make)
  assert.deepEqual([moved.accounts,asked(moved)],[[],[[2,'sameStudent','bb'],[2,'otherNumber','keep']]])
  // A code for one of them with the other one's number is a mistake to fix.
  assert.deepEqual(again(twins,[{...child,code:'S2',owes:'99'}]).problems.map(n => n.code),['codePhone'])
})

test('removing access is remembered by person, not only by number',() => {
  const state = changed(({accounts}) => {accounts[0].studentIds = []; accounts[0].code = '01000000009'})
  const [student] = state.data.students, account = state.accounts[0].id
  const past = [{account,student:student.id,code:'01000000001'}]
  // The same person came back with a new number.
  assert.deepEqual(asked(again(state,[{...child,code:student.code,phone:'01000000009'}],past)),[[2,'removed','keep']])
  // Unlinked before the app kept the details.
  assert.deepEqual(asked(again(changed(({accounts}) => {accounts[0].studentIds = []}),[child],[{student:student.id}])).length,0)
  const older = changed(({accounts}) => {accounts[0].studentIds = []})
  assert.deepEqual(asked(again(older,[child],[{student:older.data.students[0].id}])),[[2,'removed','keep']])
  // An account that is off is offered with a warning.
  const off = changed(({accounts}) => {accounts[0].code = '01000000009'; accounts[0].enabled = false})
  const offered = again(off,[{...child,student:'سليم أحمد'}],[{account:off.accounts[0].id,student:off.data.students[0].id,code:'01000000001'}])
  assert.match(questionChoices(offered.questions[0],a => a)[0][1],/موقوف/)
})

test('weak matches ask, and rejected or repeated rows never decide for others',() => {
  const bare = changed(({data,accounts}) => {Object.assign(data.students[0],{code:'P01',phone:undefined}); accounts.length = 0})
  assert.deepEqual(asked(again(bare,[{...child,code:'P02',owes:'350'}])),[[2,'sameStudent',undefined]]) // another code
  assert.deepEqual(asked(again(bare,[{...child,student:'يوسف أحمد السيد',code:'P01',teacher:'معلم آخر'}])),[[2,'sameStudent',undefined]])
  const state = changed(({data}) => {Object.assign(data.students[0],{code:'P01',age:7})})
  assert.deepEqual(asked(again(state,[{...child,age:'15'}])),[[2,'sameStudent',undefined]])
  // The wrong name on P01 is refused, so it does not make the next row a new student.
  const typo = again(state,[{...child,student:'شخص آخر',code:'P01'},{...child,code:'P02'}])
  assert.deepEqual([typo.rows.map(r => r.state),typo.students],[['error','existing'],[]])
  // One new child under the old and the new number of the family.
  const moved = changed(({accounts}) => {accounts[0].code = '01000000009'}), omar = {...child,student:'عمر أحمد'}
  const twice = again(moved,[omar,{...omar,phone:'01000000009'}],[{account:moved.accounts[0].id,student:moved.data.students[0].id,code:'01000000001'}],
    [{row:2,code:'oldNumber',choice:moved.accounts[0].id}])
  assert.deepEqual([twice.students.length,twice.problems.map(n => n.code)],[1,['repeated']])
  // The review shows what stays, not what the file says.
  const kept = again({...moved,data:{...moved.data,entries:plan([{...child,owes:'350'}]).balances.map(e => ({...e,studentId:moved.data.students[0].id}))}},[{...child,owes:'900'}])
  assert.match(kept.rows[0].detail,/01000000009/); assert.doesNotMatch(kept.rows[0].detail,/900/)
  // Ambiguous or renamed teachers.
  const team = [{row:2,name:'حسن',role:'معلم',phone:'01000000004'},{row:3,name:'حسن',role:'معلم',phone:'01000000005'}]
  assert.deepEqual(plan([{...child,teacher:'حسن'}],school(),[],team).problems.map(n => n.code),['repeated','teacherRow'])
  const data = school(); data.people[1].name = 'محمد السعيد إبراهيم'
  const renamed = plan([child],data,[{id:'t1',role:'teacher',code:'01000000003',name:data.people[1].name,oldName:'محمد سعيد',enabled:true,active:true,studentIds:[]}])
  assert.deepEqual([renamed.people,renamed.students[0].teacherId,renamed.concerns.map(n => n.code)],[[],'t1',['renamed']])
  for (const currency of ['جنيه إسترليني','دولار كندي']) assert.deepEqual(plan([{...child,owes:'5',currency}]).problems.map(n => n.code),['currency'])
  assert.deepEqual(plan([{...child,code:'=UPPER(A2)'}]).problems.map(n => n.code),['formula'])
  const sheet = (...cells:string[]) => detect(readPasted(cells.join('\t')+'\nأ\tب\t01000000001\tمعلم'))
  for (const found of [sheet('Name','Teacher','Guardian mobile','Role'),sheet('الاسم','المعلم','موبايل ولي الأمر','الوظيفة')]) assert.deepEqual([!!found.students,!!found.team],[true,false])
  assert.deepEqual([sheet('Student name','Teacher','الموبايل','Guardian phone').students?.map.phone,sheet('Student name','Teacher','Phone','الموبايل').students?.twice],[3,['phone']])
})

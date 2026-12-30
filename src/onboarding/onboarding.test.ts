import assert from 'node:assert/strict'
import {test} from 'node:test'
import {strToU8, zipSync} from 'fflate'
import type {Academy, Entry} from '../core/types'
import {balanceIssue, openings, openingFields} from '../balance/model'
import {plusDays, today} from '../core/time'
import {emptyAcademy} from '../core/seed'
import {alphabet, groupCode, passwordIssue, readCode} from './activation'
import type {Invite} from './client'
import {detect, nameKey, phoneKey, readActivity, readDay, readRole, studentRows, teamRows, templateSheets, whatsappNumber} from './columns'
import {demoAccounts, planImport, type AccountInfo, type ImportInput} from './plan'
import {inviteMessage, noteText} from './text'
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

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {emptyAcademy,createSeed,demoActor} = require('../src/core/seed.ts')
const {applyBatch} = require('../src/core/records.ts')
const {create,acknowledge,decide,edit} = require('../src/finance/model.ts')
const {calculate,calculationFields} = require('../src/payops/salary.ts')
const {ownerFields} = require('../src/payops/statistics.ts')
const {prepareEntry} = require('../server/entries.ts')
const {authorizeFinance} = require('../server/finance.ts')
const {isPayOp,authorize,canRead} = require('../server/payOps.ts')
const {batch} = require('../server/validation.ts')

test('server adapters validate complete salary evidence and scoped private records after prepareEntry',()=>{
  const {people,students} = createSeed()
  let data = {...emptyAcademy(),people,students}
  const manager = demoActor('manager',data), teacher = demoActor('teacher',data), coordinator = demoActor('coordinator',data)
  const target = {staffId:teacher.id}
  const month='2024-02', currency='EGP'
  function write(actor,candidate) {
    const record = structuredClone(candidate)
    const changes = [{collection:'entries',record}]
    if (record.kind==='salary') batch({revision:data.revision,changes})
    const after = applyBatch(data,changes)
    const old = prepareEntry(actor,record,data,after)
    if (isPayOp(record.kind)) authorize(actor,record,old,data,after)
    else authorizeFinance(actor,record,old,data,after)
    data = after
    return record
  }
  const rate = write(manager,create('rate',manager,'payRate',{amount:'10000',currency,month,basis:'month',version:'1'},target))
  assert.equal(canRead(coordinator,rate,data),false)
  assert.throws(()=>write(teacher,edit(rate,{...rate.fields,amount:'9'})),{status:403})
  assert.throws(()=>write(manager,edit(rate,{...rate.fields,amount:'9'})),{status:403})
  const pay = calculate(data,teacher.id,month,currency,[{type:'zoom',amount:'1000',reason:'Reviewed example'}])
  const salary = create('salary',manager,'salary',{...calculationFields(pay.detail),amount:pay.amount,status:'pending',month,currency},target)
  assert.throws(()=>write(manager,{...salary,fields:{...salary.fields,amount:'10000'}}),{status:400})
  const pending = write(manager,salary)
  assert.throws(()=>write(manager,decide(pending,manager,'approved','')),{status:400})
  assert.throws(()=>write(coordinator,acknowledge(pending,'')),{status:403})
  const confirmed = write(teacher,acknowledge(pending,''))
  const approved = write(manager,decide(confirmed,manager,'approved',''))
  assert.equal(approved.fields.amount,'9000')
  const wallet = write(teacher,create('wallet',teacher,'payWallet',{network:'instapay',destination:'testing.only@instapay',
    version:'1',status:'pending'},target))
  const verified = edit(wallet,{...wallet.fields,status:'verified',reviewerId:manager.id})
  assert.throws(()=>write(teacher,verified),{status:403})
  assert.equal(canRead(coordinator,write(manager,verified),data),false)
  const archive = write(manager,create('owner',manager,'ownerSnapshot',ownerFields(data,month)))
  assert.equal(canRead(teacher,archive,data),false)
  assert.equal(JSON.parse(archive.fields.EGP).salaries,'9000')
  assert.throws(()=>write(manager,edit(archive,archive.fields)),{status:403})
})

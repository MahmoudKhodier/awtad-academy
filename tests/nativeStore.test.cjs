const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createSeed}=require('../src/core/seed.ts')
const {StaleData}=require('../src/core/records.ts')
const records=new Map()
let fail=false
class File {
 constructor(root,name){this.path=root+name}
 get exists(){return records.has(this.path)}
 async text(){
  const data=records.get(this.path)
  await new Promise(ok=>setImmediate(ok))
  return data
 }
 write(text){
  if(fail){records.set(this.path,'{"unfinished"');throw new Error('STORAGE')}
  records.set(this.path,text)
 }
}
for(const [mod,stub] of [['expo-file-system',{Paths:{document:'priv/'},File}],['expo-secure-store',{}]]){
 const path=require.resolve(mod)
 require.cache[path]={filename:path,id:path,loaded:true,exports:stub}
}
const {loadLocal,storeLocal}=require('../src/core/local.ts')
test('Concurrent native writers have a single winner, damaged interrupted writes preserve that winner',async()=>{
 assert.equal(await loadLocal(),undefined)
 const original=createSeed(new Date('2026-12-23T09:00:00Z'))
 await storeLocal({...original,revision:1},0)
 const money=n=>({...original,revision:2,entries:[{id:'budget'+n,authorId:'m1',kind:'budget',createdAt:new Date().toISOString(),fields:{amount:String(n),currency:'EGP',month:'2026-12'}}]})
 const a=money(1500),b=money(2100)
 const result=await Promise.allSettled([storeLocal(a,1),storeLocal(b,1)])
 assert.equal(result[0].status,'fulfilled')
 assert.equal(result[1].status,'rejected')
 assert.ok(result[1].reason instanceof StaleData)
 assert.deepEqual(await loadLocal(),a)
 fail=true
 await assert.rejects(storeLocal({...b,revision:3},2),/STORAGE/)
 assert.deepEqual(await loadLocal(),a)
 fail=false
 await storeLocal({...a,revision:3},2)
 assert.equal((await loadLocal()).revision,3)
 for(const key of records.keys())records.set(key,'{')
 await assert.rejects(loadLocal(),/STORAGE/)
})

const {test} = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const {createRoot} = require('react-dom/client')
const {mount,scriptedApi}=require('./sessionHarness.cjs')
const {demoActor,createSeed}=require('../src/core/seed.ts')

// Keep React's render/commit lifecycle real and deliver popstate manually so
// a stale action can be invoked in the gap between Back and the URL change.
test('an earlier screen stays retired across Back, forward and role changes', async t => {
  const handlers = new Map(), stack = []
  let index = 0, backRequested = false, view
  const location = {hash:'#today'}
  const history = {
    get state() { return stack[index]?.state },
    replaceState(state, _title, hash) { stack[index]={state,hash}; location.hash=hash },
    pushState(state, title, hash) {
      index++
      stack.length=index
      this.replaceState(state,title,hash)
    },
    back() { backRequested=true },
  }
  const target = {
    addEventListener(name, cb) { handlers.set(name,cb) },
    removeEventListener(name, cb) { if (handlers.get(name)===cb) handlers.delete(name) },
  }
  const globals = {
    IS_REACT_ACT_ENVIRONMENT:true,
    window:{...target,location,history,HTMLIFrameElement:class {}},
    document:{...target,querySelector:()=>null},
  }
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]})
  }
  const rn=require.resolve('react-native'), prior=require.cache[rn]
  require.cache[rn]={id:rn,filename:rn,loaded:true,exports:{Platform:{OS:'web'}}}
  const {useJourney}=require('../src/core/navigation.ts')
  if(prior)require.cache[rn]=prior
  else delete require.cache[rn]
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  function Screen({role}) { view=useJourney(role); return null }
  const as=role=>React.act(async()=>root.render(React.createElement(Screen,{role})))
  const visit=async pos=>{
    index=pos
    location.hash=stack[index].hash
    await React.act(async()=>handlers.get('popstate')({state:history.state}))
  }
  try {
    await as('manager')
    const home=view
    await React.act(async()=>{
      home.go('payments')
      assert.equal(home.isCurrent(),false)
    })
    const review=view
    assert.equal(review.isCurrent(),true)
    assert.equal(location.hash,'#payments')
    await React.act(async()=>{
      review.go('payments')
      assert.equal(review.isCurrent(),true,'same page is a no-op')
      assert.equal(review.back(),true)
      assert.equal(review.isCurrent(),false,'retire before popstate, even before React renders')
    })
    assert.equal(backRequested,true)
    assert.equal(location.hash,'#payments')
    await visit(0)
    assert.equal(view.route.name,'today')
    assert.equal(home.isCurrent(),false,'history does not revive the old home closure')
    assert.equal(view.isCurrent(),true)
    await visit(1)
    assert.equal(view.route.name,'payments')
    assert.equal(view.isCurrent(),true)
    assert.equal(review.isCurrent(),false,'forward must issue a fresh visit')
    await React.act(async()=>view.go('finance'))
    const managerView=view
    assert.equal(managerView.route.name,'finance')
    await as('parent')
    assert.equal(managerView.isCurrent(),false)
    assert.equal(view.route.name,'today')
    await visit(1)
    assert.equal(view.route.name,'today','ignore old history from a different role')
    const parent=view
    await React.act(async()=>parent.go('finance'))
    assert.equal(view.route.name,'today')
    assert.equal(parent.isCurrent(),true,'a denied route leaves the current page active')
  } finally {
    await React.act(async()=>root.unmount())
  }
})

test('a sibling selection retires the previous view immediately and rejects stale selectors',async t=>{
  const data=createSeed(),actor=demoActor('parent',data)
  const {api,calls}=scriptedApi(t,{actor,data})
  const app=await mount(t,{api,token:'test-guardian'})
  const initial=app.current
  const [first,second]=actor.studentIds
  assert.equal(initial.student.id,first)
  assert.equal(initial.viewCurrent(),true)
  initial.selectStudent('outside-this-family')
  assert.equal(initial.viewCurrent(),true)
  initial.selectStudent(second)
  assert.equal(initial.viewCurrent(),false,'expires before another render')
  initial.selectStudent(first)
  const sibling=app.current
  assert.equal(sibling.student.id,second)
  assert.equal(sibling.viewCurrent(),true)
  assert.equal(initial.viewCurrent(),false)
  assert.deepEqual(calls.map(c=>c.name),['state'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {accents,c,pick,setScheme,themed,toneFor} from './palette.ts'

function luminance(rgb:string) {
  const components = rgb.slice(1).match(/../g)!.map(pair=>parseInt(pair,16)/255)
    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  return components[0]*.2126 + components[1]*.7152 + components[2]*.0722
}
function contrast(a:string,b:string) {
  const x=luminance(a)+.05,y=luminance(b)+.05
  assert.ok(Math.max(x/y,y/x)>=4.5, a+' and '+b+' need 4.5:1 for normal text')
}

for(const scheme of ['light','dark'] as const)test(scheme+' activity colours meet text contrast on their own surfaces',t=>{
  setScheme(scheme)
  t.after(()=>setScheme('light'))
  for(const tone of Object.values(accents)){
    contrast(tone.solid,c.white)
    contrast(tone.solid,c.onSolid)
    contrast(tone.ink,c.onSolid)
    contrast(tone.ink,c.white)
    contrast(tone.solid,c.bg)
    contrast(tone.ink,tone.soft)
    contrast(tone.light,c.nav)
  }
  for(const background of [c.bg,c.white,c.pale]) {
    contrast(c.muted,background)
    contrast(c.ink,background)
  }
  contrast(c.amber,c.cream)
  contrast(c.success,c.successBg)
  contrast(c.danger,c.red)
  contrast(c.nav,c.gold)
  for(const colour of [c.forest,c.brand,c.amber,c.danger,c.success,c.blue,c.fee,c.indigo,c.rose,c.lessonBlue])contrast(colour,c.white)
  contrast(c.fee,c.feeSoft)
  contrast(c.ink,c.feeSoft)
  contrast(c.indigo,c.indigoSoft)
  contrast(c.onSolid,c.danger)
  contrast(c.onSolid,c.indigo)
  contrast(c.onNav,c.nav)
  contrast(c.onNav,c.deep)
})
test('a scheme change reaches live colours and gives style tables a new identity',t=>{
  t.after(()=>setScheme('light'))
  const table=themed(()=>({card:{backgroundColor:c.white,borderColor:pick('#111111','#EEEEEE')}}))
  const light=table.card,tone=accents.quran
  assert.equal(light,table.card)
  assert.equal(light.borderColor,'#111111')
  setScheme('dark')
  assert.notEqual(table.card,light)
  assert.equal(table.card.backgroundColor,c.white)
  assert.notEqual(c.white,light.backgroundColor)
  assert.equal(tone,accents.quran)
  assert.equal(table.card.borderColor,'#EEEEEE')
  setScheme('light')
  assert.equal(table.card,light)
  assert.equal(c.white,'#FFFFFF')
})
test('children and parents can follow stable activity colours across pages',()=>{
  const activities=[toneFor('schedule'),toneFor('plan'),toneFor('learning'),toneFor('learning','games'),
    toneFor('messages'),toneFor('payments'),toneFor('reports'),toneFor('library'),
    toneFor('learning','link'),toneFor('learning','board')]
  assert.equal(new Set(activities.map(key=>accents[key].solid)).size,activities.length)
  assert.equal(toneFor('schedule'),toneFor('lesson'))
  assert.equal(toneFor('payments'),toneFor('subscriptions'))
  assert.equal(toneFor('reports'),toneFor('work','insights'))
  assert.notEqual(toneFor('learning','listen'),toneFor('learning'))
})

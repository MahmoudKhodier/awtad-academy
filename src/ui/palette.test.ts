import test from 'node:test'
import assert from 'node:assert/strict'
import {accents,c,toneFor} from './palette.ts'

function luminance(rgb:string) {
  const components = rgb.slice(1).match(/../g)!.map(pair=>parseInt(pair,16)/255)
    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  return components[0]*.2126 + components[1]*.7152 + components[2]*.0722
}
function contrast(a:string,b:string) {
  const x=luminance(a)+.05,y=luminance(b)+.05
  assert.ok(Math.max(x/y,y/x)>=4.5, a+' and '+b+' need 4.5:1 for normal text')
}

test('activity colours meet text contrast on their own surfaces',()=>{
  for(const tone of Object.values(accents)){
    contrast(tone.solid,c.white)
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

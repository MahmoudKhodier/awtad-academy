// Walk the built, disconnected demo with touch, keyboard, and browser history.
import assert from 'node:assert/strict'
import {openBrowser,pageFor,settle,inspect} from './harness.mjs'
const {expect}=await import('@playwright/test')
const browser=await openBrowser()
const dist=process.argv[2]||'dist'
const time='2026-12-23T10:05:00Z'
async function scenario(role,width,lang,work){
 const {page,external,errors}=await pageFor(browser,{dist,time,role,width,height:width<500?640:800,lang})
 const at=async name=>{
   await page.waitForURL(url=>url.hash==='#'+name)
   await settle(page)
 }
 try{
   await work(page,at)
   assert.deepEqual((await inspect(page)).overflow,[])
   assert.deepEqual(external,[])
   assert.deepEqual(errors,[])
   console.log('PASS',role,width,lang,work.name)
 }finally{await page.close()}
}
function listVisit(list,tileId,destination){
 return async function restore(page,at){
   const small=page.viewportSize().width<500
   const nav=name=>page.getByTestId((small?'tab-':'side-')+name)
   const scroll=page.getByTestId('main-scroll')
   if(list!=='home')await nav(list).click()
   await at(list)
   const tile=page.getByTestId(tileId)
   const y=()=>scroll.evaluate(el=>el.scrollTop)
   for(const path of ['header','browser','keyboard']){
     await tile.evaluate(el=>el.scrollIntoView({block:'center'}))
     await settle(page)
     const offset=await y()
     if(small)assert.ok(offset>0,'exercise a scrolled list')
     const next=await tile.evaluate(el=>{
       const buttons=Array.from(el.closest('[role=main]').querySelectorAll('[role=button][tabindex="0"]'))
       return buttons[buttons.indexOf(el)+1]?.dataset.testid
     })
     if(path==='keyboard')await tile.press('Enter')
     else if(small)await tile.tap()
     else await tile.click()
     await at(destination)
     if(path==='header')await page.getByTestId('page-back').click()
     else if(path==='browser')await page.goBack()
     else await page.keyboard.press('Escape')
     await at(list)
     await expect(tile).toBeFocused()
     assert.ok(Math.abs(await y()-offset)<=2,'restore offset on '+path+' for '+tileId)
     assert.ok(await tile.evaluate(el=>{
       const b=el.getBoundingClientRect(),frame=el.closest('[data-testid="main-scroll"]').getBoundingClientRect()
       return b.top>=frame.top-1 && b.bottom<=frame.bottom+1
     }),'origin must be clear of navigation')
     assert.ok(next,'next tile has an identity')
     await page.keyboard.press('Tab')
     await expect(page.getByTestId(next)).toBeFocused()
     assert.ok(!await page.evaluate(value=>JSON.stringify([history.state,location.href,localStorage,sessionStorage]).includes(value),tileId))
   }
   await nav(list==='tools'?'today':list==='home'?'programs':'home').click()
   await nav(list).click()
   await at(list)
   assert.equal(await y(),0,'new visits start at the top')
 }
}
const titles=[
 ['بطاقات الذاكرة','Memory match'],['الكلمة المخفية','Missing word'],['رتّب الآيات','Put ayahs in order'],
 ['ما الآية التالية؟','What comes next?'],['استمع وأكمل','Listen and continue'],
]
async function games(page,at){
 const ar=await page.evaluate(()=>document.documentElement.lang==='ar')
 const main=page.getByRole('main')
 await page.keyboard.press('F2')
 await at('search')
 const input=main.getByRole('textbox')
 for(const pair of titles){
   const title=pair[ar?0:1]
   await input.fill(title)
   await expect(main.getByTestId('hit-0')).toHaveText(title)
   await input.press('Enter')
   await at('learning')
   await expect(main.getByRole('radio',{name:title,exact:true})).toBeChecked()
   await expect(main.getByTestId('learning-screen')).toContainText(ar?'يونس طارق':'Younes Tarek')
   await expect(page.getByRole('dialog')).toHaveCount(0)
   await expect(main.getByRole('button',{name:ar?'ابدأ اللعبة':'Start game',exact:true})).toBeVisible()
   assert.deepEqual((await inspect(page)).overflow,[])
   await page.keyboard.press('Escape')
   await at('search')
   await expect(input).toHaveValue(title)
   await expect(main.getByTestId('hit-0')).toBeFocused()
 }
}
async function applicationDraft(page,at){
 const main=page.getByRole('main')
 await page.getByTestId('tab-tools').click()
 await at('tools')
 await page.getByTestId('service-enrollments').click()
 await at('enrollments')
 const review=main.getByRole('button',{name:'متابعة التسجيل',exact:true}).first()
 const notes=main.getByRole('textbox',{name:'نتيجة التواصل والملاحظات'})
 const draft='اتصال تجريبي بعد العصر'
 const persisted=()=>page.evaluate(value=>JSON.stringify([history.state,location.href,localStorage,sessionStorage]).includes(value),draft)
 for(const path of ['header','browser','keyboard']){
   await review.click()
   await notes.fill(draft)
   assert.equal(await persisted(),false)
   if(path==='header')await page.getByTestId('page-back').click()
   else if(path==='browser')await page.goBack()
   else {
     // Multiline inputs consume Escape while the user edits text.
     await notes.press('Tab')
     await page.keyboard.press('Escape')
   }
   await review.click()
   await expect(notes).toHaveValue(draft)
   await expect(main.getByText(/استعدنا مسودتك/)).toBeVisible()
   await main.getByRole('button',{name:'رجوع',exact:true}).click()
   await main.getByRole('button',{name:'الرجوع دون حفظ',exact:true}).click()
   await review.click()
   await expect(notes).toHaveValue('')
   assert.equal(await persisted(),false)
   await page.getByTestId('page-back').click()
   await expect(review).toBeVisible()
 }
}
try{
 for(const role of ['parent','teacher','coordinator','manager']){
   await scenario(role,320,'ar',listVisit('tools','service-library','library'))
 }
 for(const width of [390,1280]){
   const lang=width===390?'ar':'en'
   for(const page of ['home','programs'])await scenario('visitor',width,lang,listVisit(page,'program-card-camp','program/camp'))
   await scenario('parent',width,lang,games)
 }
 await scenario('parent',1280,'en',listVisit('tools','service-library','library'))
 await scenario('coordinator',320,'ar',applicationDraft)
}finally{await browser.close()}

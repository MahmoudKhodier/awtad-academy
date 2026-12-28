// Exercise the packaged app in an isolated demo, with no external requests.
import assert from 'node:assert/strict'
import {openBrowser, pageFor, settle, inspect} from './harness.mjs'
const {expect}=await import('@playwright/test')

const browser=await openBrowser()
const quick={
  parent:['plan','learning-games','schedule','payments'],
  teacher:['roster','schedule','reports','learning'],
  visitor:['programs','login','registered','contact'],
  coordinator:['requests','enrollments','schedule-open','roster'],
  manager:['oversight','enrollments','requests','finance'],
}

async function verify(role,lang,width) {
  const {page,errors,external}=await pageFor(browser,{role,lang,width,height:width<500?710:900,time:'2026-12-28T09:30:00Z'})
  const main=page.getByRole('main')
  const input=main.getByRole('textbox')
  const hit=index=>main.getByTestId('hit-'+index)
  async function at(hash){
    await page.waitForURL(url=>url.hash==='#'+hash)
    await settle(page)
  }
  async function search(){
    if(width>500) await page.keyboard.press('F2')
    else await page.getByTestId('quick-search').click()
    await at('search')
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()
    for(const key of quick[role])await expect(main.getByTestId('service-'+key)).toBeVisible()
    const layout=await inspect(page)
    assert.deepEqual(layout.overflow,[])
  }
  try {
    await search()
    const privateQuery='never-save-search-73019'
    await input.fill(privateQuery)
    await expect(hit(0)).toHaveCount(0)
    assert.ok(!await page.evaluate(q=>[location.href,history.state,localStorage,sessionStorage].some(value=>
      JSON.stringify(value).includes(q)),privateQuery))
    await main.getByTestId('clear-search').click()
    await expect(input).toBeFocused()
    if (role==='parent') {
      await input.fill('القُرآن')
      await expect(hit(0)).toHaveText(lang==='ar'?'مصحف الطالب':'Study Quran')
      await input.fill(lang==='ar'?'games':'الألعاب')
      await expect(hit(0)).toHaveText(lang==='ar'?'ألعاب الحفظ':'Memory games')
      await input.press('Enter')
      await at('learning')
      await expect(page).toHaveTitle(/^(ألعاب الحفظ|Memory games) · /)
      await page.getByTestId('page-back').click()
      await at('search')
      await expect(input).toHaveValue(lang==='ar'?'games':'الألعاب')
      await expect(hit(0)).toBeFocused()
      await input.fill('مواعيد')
      await input.press('ArrowDown')
      await input.press('ArrowDown')
      await input.press('Enter')
      await at('availability')
      await page.keyboard.press('Escape')
      await at('search')
      await expect(input).toHaveValue('مواعيد')
      await expect(hit(1)).toBeFocused()
      await page.keyboard.press('Escape')
      await at('today')
      await search()
      await main.getByTestId('service-learning-games').click()
      await at('learning')
      await expect(page).toHaveTitle(/^(ألعاب الحفظ|Memory games) · /)
    } else if (role==='teacher') {
      await input.fill('٨١٠٢٠٢')
      await expect(hit(0)).toHaveCount(0)
      await input.fill(lang==='ar'?'Tarek':'طارق')
      await expect(main.getByTestId(/^hit-/)).toHaveCount(2)
      await input.press('Enter')
      await settle(page)
      assert.equal(new URL(page.url()).hash,'#search')
      await input.fill('۸۱۰۲۰۱')
      await expect(hit(0)).toContainText('810201')
      await input.press('Enter')
      await at('student')
      await expect(main).toContainText('810201')
    } else if (role==='visitor') {
      await input.fill(lang==='ar'?'football':'كرة القدم')
      await input.press('Enter')
      await at('program/football')
    } else {
      const key=role==='manager'?'finance':'schedule-open'
      await main.getByTestId('service-'+key).click()
      await at(role==='manager'?'finance':'schedule')
      if (role==='coordinator')await expect(page).toHaveTitle(/^(المواعيد الشاغرة|Open times) · /)
    }
    assert.deepEqual(errors,[])
    assert.deepEqual(external,[])
    console.log('PASS',role,lang,width)
  } catch(error) {
    console.error(role,lang,width,new URL(page.url()).hash,(await main.innerText()).slice(0,400))
    throw error
  } finally {
    await page.close()
  }
}

try {
  for (const role of Object.keys(quick)) {
    await verify(role,'ar',320)
    await verify(role,'en',1280)
  }
} finally {
  await browser.close()
}

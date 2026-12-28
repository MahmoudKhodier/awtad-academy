// Local, isolated rendering. Never follow external links or share a real browser profile.
import child from 'node:child_process'
import {existsSync,readdirSync,readFileSync,mkdirSync} from 'node:fs'
import {resolve,join,sep,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
if(process.platform==='win32'){
 const spawn=child.spawn
 child.spawn=(cmd,args,options)=>spawn(cmd,args,{...options,windowsHide:true})
}
const {chromium}=await import('@playwright/test')
export const root=fileURLToPath(new URL('../../',import.meta.url))
export const base='https://awtad.invalid/reports/demo/awtad/'
const defaultScene={role:'parent',lang:'ar',width:390,height:844,hash:''}
export async function openBrowser(){
 const cache=join(process.env.LOCALAPPDATA||'', 'ms-playwright')
 let executablePath=process.env.AWTAD_CHROMIUM_PATH
 if(!executablePath&&process.platform==='win32'&&existsSync(cache)){
   for(const dir of readdirSync(cache).filter(x=>x.startsWith('chromium_headless_shell-')).sort().reverse()){
    const match=readdirSync(join(cache,dir),{recursive:true}).find(file=>/chrome-headless-shell\.exe$/i.test(file))
    if(match){executablePath=join(cache,dir,match);break}
   }
 }
 return chromium.launch({headless:true,executablePath,args:['--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1,EXCLUDE localhost','--disable-background-networking','--disable-gpu','--no-first-run']})
}
export async function pageFor(browser,opts={}){
 const settings={...defaultScene,...opts}
 const {lang,role,width,height,hash}=settings
 const dist=resolve(root,settings.dist||'dist')
 const page=await browser.newPage({viewport:{width,height},isMobile:width<=500,hasTouch:width<=500,serviceWorkers:'block',acceptDownloads:!!settings.acceptDownloads,locale:lang==='ar'?'ar-EG':'en-GB',timezoneId:'Africa/Cairo'})
 page.setDefaultTimeout(6500)
 const external=[],errors=[],warnings=[]
 page.on('pageerror',e=>errors.push(e.message+' '+e.stack?.slice(0,450)))
 page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());else if(msg.type()==='warning')warnings.push(msg.text())})
 await page.route('**/*',async route=>{
  const url=route.request().url()
  const local=decodeURIComponent(new URL(url).pathname.slice(new URL(base).pathname.length))
  const path=resolve(dist,local||'index.html')
  if(!url.startsWith(base)||!path.startsWith(dist+sep)||!existsSync(path)){
   if(settings.api&&url.startsWith(settings.api+'/api/'))return route.continue()
   external.push(new URL(url).origin)
   return route.abort('blockedbyclient')
  }
  return route.fulfill({path})
 })
 await page.addInitScript(({lang,role})=>{
   if(sessionStorage.getItem('test-session'))return
   sessionStorage.setItem('test-session','1')
   localStorage.setItem('awtad.lang',lang)
   localStorage.setItem('awtad.demo.role.v1',role)
 },{lang,role})
 if(settings.time)await page.clock.setFixedTime(new Date(settings.time))
 await page.goto(base+'index.html'+(hash?'#'+hash:''),{waitUntil:'domcontentloaded',timeout:35000})
 try{await page.getByTestId('main-scroll').waitFor({state:'visible',timeout:16000})}
 catch(e){
  const failure=resolve(root,'.work','last-failed.png')
  await page.screenshot({path:failure})
  throw Error([e.message,errors.slice(0,6).join('\n'),external.join(', '),(await page.locator('body').innerText()).slice(0,300),failure].join('\n'))
 }
 await settle(page)
 return {page,external,errors,warnings}
}
export async function settle(page){
 await page.evaluate(()=>document.fonts.ready)
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
}
export async function shot(page,path){
 mkdirSync(dirname(path),{recursive:true})
 await settle(page)
 await page.screenshot({path,animations:'disabled',caret:'hide'})
}
export async function inspect(page){
 return page.evaluate(()=>{
  const viewport=innerWidth
  const overflow=[]
  for(const item of document.querySelectorAll('body *:not(svg *):not(script):not(style)')){
   const rect=item.getBoundingClientRect(),css=getComputedStyle(item)
   if(rect.width<=0||rect.height<=0||css.visibility==='hidden'||item.closest('[aria-hidden="true"]'))continue
   if((rect.left<-1||rect.right>viewport+1)&&(!item.children.length||item.matches('[role=button]'))){
    overflow.push({label:item.textContent?.slice(0,65),left:Math.round(rect.left),right:Math.round(rect.right)})
   }
  }
  return {viewport,document:document.documentElement.scrollWidth,overflow:overflow.slice(0,10)}
 })
}

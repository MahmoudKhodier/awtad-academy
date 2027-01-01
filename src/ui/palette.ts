import type {Route, RouteName} from '../core/types'

// Every screen reads the same palette objects. Changing the scheme swaps their
// values, then the app renders again from the top, so open forms keep their text.
export type Scheme = 'light'|'dark'
let scheme:Scheme='light'
const swaps:(()=>void)[]=[]
type Shade = string|{[key:string]:string}
function copy<T extends object>(target:T,from:T) {
  for(const key of Object.keys(from) as (keyof T)[]) {
    const value=from[key]
    if(value&&typeof value==='object')copy(target[key] as object,value)
    else target[key]=value
  }
}
/** One live object holding the current scheme's colours. */
export function paired<T extends Record<string,Shade>>(light:T,dark:NoInfer<T>):T {
  const live=structure(light)
  swaps.push(()=>copy(live,scheme==='dark'?dark:light))
  if(scheme==='dark')copy(live,dark)
  return live
}
function structure<T extends object>(from:T):T {
  return Object.fromEntries(Object.entries(from).map(([key,value])=>[key,value&&typeof value==='object'?structure(value):value])) as T
}
export function setScheme(next:Scheme) {
  if(next===scheme)return
  scheme=next
  for(const swap of swaps)swap()
}
/** A colour used in one place. Call it while rendering, or inside themed(). */
export const pick=(light:string,dark:string)=>scheme==='dark'?dark:light
/** Build a style table once per scheme. Each scheme keeps its own style objects. */
export function themed<T extends object>(make:()=>T):T {
  const made:Partial<Record<Scheme,T>>={}
  return new Proxy({} as T,{get:(_,key)=>Reflect.get(made[scheme]??=make(),key)})
}

// A permanent meaning for each colour. Keep the noun and icon on screen too.
// solid accepts onSolid text, ink accepts the matching soft surface, and light
// is reserved for icons on the navigation rail.
export const accents = paired({
  home:     {solid:'#243D77', ink:'#182D59', soft:'#E5EDFF', light:'#FFCF75'},
  lessons:  {solid:'#1957B8', ink:'#143F8A', soft:'#E0EEFF', light:'#83C7FF'},
  plan:     {solid:'#065A80', ink:'#0C4666', soft:'#DAF2FF', light:'#72D4EF'},
  listen:   {solid:'#4E45AB', ink:'#393192', soft:'#E5E7FF', light:'#B9B9FF'},
  quran:    {solid:'#007268', ink:'#00554D', soft:'#D8F5EC', light:'#69ECD0'},
  library:  {solid:'#785800', ink:'#644706', soft:'#FFF0B2', light:'#FFD576'},
  board:    {solid:'#0D619B', ink:'#084977', soft:'#D8EFFF', light:'#7ED3FF'},
  verses:   {solid:'#AD3745', ink:'#892836', soft:'#FFE3DE', light:'#FFA897'},
  games:    {solid:'#6935D1', ink:'#492499', soft:'#EEE6FF', light:'#C9A4FF'},
  messages: {solid:'#AC275E', ink:'#851741', soft:'#FFE3EF', light:'#FF9BC7'},
  money:    {solid:'#A6450B', ink:'#863507', soft:'#FFEAD1', light:'#FFB474'},
  reports:  {solid:'#494BB1', ink:'#333689', soft:'#E8E8FF', light:'#B3B6FF'},
  people:   {solid:'#136782', ink:'#114B65', soft:'#DDF3FB', light:'#84D8EF'},
  services: {solid:'#435577', ink:'#243655', soft:'#E7EDF6', light:'#C8D7F2'},
}, {
  home:     {solid:'#A9C1F5', ink:'#D3DFFB', soft:'#22304F', light:'#FFCF75'},
  lessons:  {solid:'#83BBFF', ink:'#C2DDFF', soft:'#16304F', light:'#83C7FF'},
  plan:     {solid:'#6CC8E8', ink:'#B9E6F6', soft:'#11343F', light:'#72D4EF'},
  listen:   {solid:'#B4B0FF', ink:'#D8D5FF', soft:'#2B2A55', light:'#B9B9FF'},
  quran:    {solid:'#5ED6BF', ink:'#AEEFE0', soft:'#113B36', light:'#69ECD0'},
  library:  {solid:'#F0C860', ink:'#FADF9C', soft:'#3B300F', light:'#FFD576'},
  board:    {solid:'#74C4F5', ink:'#BCE3FB', soft:'#123349', light:'#7ED3FF'},
  verses:   {solid:'#FF9F96', ink:'#FFCBC4', soft:'#482428', light:'#FFA897'},
  games:    {solid:'#C4A3FF', ink:'#DFCEFF', soft:'#352556', light:'#C9A4FF'},
  messages: {solid:'#FF97C3', ink:'#FFC9E0', soft:'#471F34', light:'#FF9BC7'},
  money:    {solid:'#FFAE6E', ink:'#FFD2AB', soft:'#452A12', light:'#FFB474'},
  reports:  {solid:'#B0B4FF', ink:'#D6D8FF', soft:'#2A2C54', light:'#B3B6FF'},
  people:   {solid:'#7FD0E8', ink:'#BFE8F5', soft:'#15353F', light:'#84D8EF'},
  services: {solid:'#B9C7E0', ink:'#D9E2F1', soft:'#29364A', light:'#C8D7F2'},
})
export type Accent=keyof typeof accents
const routeAccents: Record<RouteName,Accent> = {
  home:'home', programs:'lessons', program:'quran', register:'lessons', registered:'quran',
  login:'people', activate:'people', privacy:'services', refund:'money', contact:'messages', about:'home',
  help:'services', search:'services', today:'home', schedule:'lessons', lesson:'lessons',
  excuse:'lessons', change:'lessons', plan:'plan', reports:'reports', report:'reports',
  family:'people', profile:'people', link:'people', email:'people', learning:'quran',
  notices:'messages', subscriptions:'money', request:'lessons', attendance:'lessons',
  roster:'people', evaluate:'reports', work:'lessons', requests:'lessons',
  enrollments:'people', oversight:'reports', staff:'people', settings:'services',
  createSession:'lessons', student:'people', staffReport:'reports', payments:'money',
  payroll:'money', finance:'money', messages:'messages', library:'library', faculty:'people',
  availability:'lessons', quality:'reports', tools:'services', rules:'services', archive:'reports',
}
export function toneFor(name:RouteName,sub?:Route['sub']):Accent {
  if(name==='learning' && sub==='listen') return 'listen'
  if(name==='learning' && sub==='games') return 'games'
  if(name==='learning' && sub==='link') return 'verses'
  if(name==='learning' && sub==='board') return 'board'
  if(name==='tools' && sub==='zoomReview') return 'messages'
  if(name==='work' && sub==='insights') return 'reports'
  if(name==='request' && sub==='support') return 'messages'
  if(name==='messages' && sub==='assignments') return 'quran'
  return routeAccents[name]
}

// white is the card surface. onSolid is text on a solid colour or a filled
// button. nav, deep and onNav stay the same in both schemes.
const fixed = {nav:'#162646', deep:'#182D50', onNav:'#FFFFFF', gold:'#FFC76C'}
export const c = paired({
  ...fixed, bg:'#F6F4EF', white:'#FFFFFF', onSolid:'#FFFFFF', forest:'#182D50', brand:'#162646',
  primary:'#1957B8', mint:'#E0EEFF', ink:'#172440', muted:'#526178',
  line:'#D9DFE6', amber:'#854509', danger:'#AC2739',
  cream:'#FFF1D6', pale:'#F0F3F8', red:'#FFEDED', blue:'#214C87',
  success:'#00624E', successBg:'#DAF5E8', fee:'#A6450B', feeSoft:'#FFF0D9',
  indigo:'#46459C', indigoSoft:'#F0EFFF', rose:'#822451', lessonBlue:'#2358B6',
}, {
  ...fixed, bg:'#0E1620', white:'#17222F', onSolid:'#0B1622', forest:'#DCE6F5', brand:'#F2F6FF',
  primary:'#83BBFF', mint:'#16304F', ink:'#E8EDF5', muted:'#A5B4C6',
  line:'#2E3D4E', amber:'#F5BE78', danger:'#FF9CA4',
  cream:'#3A2E16', pale:'#202D3C', red:'#47222A', blue:'#A9CCFF',
  success:'#74DDB8', successBg:'#14382E', fee:'#FFAE6E', feeSoft:'#3A2A17',
  indigo:'#B9B8FF', indigoSoft:'#25264A', rose:'#FFA9CC', lessonBlue:'#8FBCFF',
})

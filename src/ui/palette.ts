import type {Route, RouteName} from '../core/types'

// A permanent meaning for each colour. Keep the noun and icon on screen too.
// solid accepts white text, ink accepts the matching soft surface, and light
// is reserved for icons on the navigation rail.
export const accents = {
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
} as const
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

export const c = {
  bg:'#F6F4EF', white:'#FFFFFF', nav:'#162646', forest:'#182D50',
  primary:accents.lessons.solid, mint:accents.lessons.soft, ink:'#172440', muted:'#526178',
  line:'#D9DFE6', gold:'#FFC76C', amber:'#854509', danger:'#AC2739',
  cream:'#FFF1D6', pale:'#F0F3F8', red:'#FFEDED', blue:'#214C87',
  success:'#00624E', successBg:'#DAF5E8',
}

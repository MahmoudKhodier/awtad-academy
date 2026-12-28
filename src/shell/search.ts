import {programName} from '../catalog/content'
import {canonicalCode} from '../core/codes'
import {normalize} from '../core/time'
import type {Activity, Actor, Person, Route, Student, T} from '../core/types'
import {gameNames} from '../learning/gameNames'
import type {Game} from '../learning/types'

export type Hit = {
  route: Route
  title: string
  description?: string
  keywords?: string
  // Primary labels in either language precede incidental keyword matches.
  titles?: readonly string[]
  code?: string
  // Prepared only for visible students, for the lifetime of this search view.
  student?: {names: readonly string[]; code: string}
}

const programAliases: Record<Activity, string> = {
  online: 'اون لاين أونلاين عن بعد زووم zoom online remote',
  onsite: 'المقر الفرع التجمع حضوري onsite on site branch',
  football: 'كورة كره تمرين مباراة ملعب رياضة soccer football sport',
  camp: 'معسكر رحلات مخيم صحبة camp',
  nursery: 'حضانة روضة preschool kindergarten nursery',
  course: 'دورات دورة كورس دروس classes courses',
}

export function programsForSearch(t: T): Hit[] {
  return (Object.keys(programAliases) as Activity[]).map(activity => ({
    route: {name:'program', activity},
    title: programName(t,activity), description: t('نشاط','Program'),
    titles: [programName(ar=>ar,activity),programName((_,en)=>en,activity)],
    keywords: programAliases[activity],
  }))
}

export function gamesForSearch(t: T): Hit[] {
  return (Object.keys(gameNames) as Game[]).map(game=>({
    route:{name:'learning',sub:'games',game},
    title:t(...gameNames[game]), titles:gameNames[game],
  }))
}

export function studentsForSearch(actor: Actor, students: readonly Student[], t: T, people?: readonly Person[]): Hit[] {
  if (!actor.id || !['teacher','coordinator','manager'].includes(actor.role)) return []
  // Match the access checks on the destination screens. A teacher projection
  // can omit the teacher's own record, while the office needs an active one.
  if (people) {
    const staff = people.find(person=>person.id===actor.id)
    if (staff ? !staff.active || staff.role!==actor.role : actor.role!=='teacher') return []
  }
  const allowed = new Set(actor.studentIds)
  const label = t('طالب','Student')
  return students.filter(st=>allowed.has(st.id) &&
    (actor.role !== 'teacher' || st.teacherId === actor.id) &&
    (actor.branchScope === undefined || st.branch === actor.branchScope)
  ).map(st=>({
    route:{name:'student',id:st.id}, title:t(st.name,st.nameEn || st.name),
    description: st.code ? label+' · '+st.code : label,
    titles:[st.name,st.nameEn], code:st.code,
    student:{names:[normalize(st.name),normalize(st.nameEn || '')],code:canonicalCode(st.code)},
  }))
}

// Index only public labels and explicit aliases. Never fold an article or strip
// punctuation from an identifier or a student's name.
function words(text:string) {
  return normalize(text).replace(/[^a-z0-9\u0621-\u064a]+/g,' ').trim()
}

function hitCode(item: Hit) {
  return item.student?.code ?? (item.code ? canonicalCode(item.code) : '')
}

export function rankedHits(items: readonly Hit[], input: string, students: readonly Hit[] = []): Hit[] {
  const query = normalize(input)
  if (!query) return items.slice()
  const phrase = words(query), terms = phrase.split(' ')
  const hasTerms = (text:string)=>terms.every(term=>text.includes(term) ||
    (term.length>4 && term.startsWith('ال') && text.split(' ').some(word=>word.startsWith(term.slice(2)))))
  const code = canonicalCode(input)
  // Only names use forgiving spelling. Applying it to a code can silently
  // turn a search for أ-12 into a match for a different student's ا-12.
  const literalTerms = code.split(/\s+/).map(part=>({code:part,name:normalize(part)})).filter(part=>part.name)
  function score(item: Hit) {
    const itemCode = hitCode(item)
    if (itemCode && itemCode === code) return 0
    if (item.route.name === 'student') {
      const names = item.student?.names ?? (item.titles ?? [item.title]).map(normalize)
      if (names.includes(query)) return 1
      for (const part of literalTerms) {
        if (!itemCode.includes(part.code) && !names.some(name=>name.includes(part.name))) return -1
      }
      return 3
    }
    if (!phrase) return -1
    const names = [item.title,...(item.titles ?? [])].map(words)
    if (names.includes(phrase)) return 1
    if (names.some(name=>name.startsWith(phrase+' '))) return 2
    if (names.some(hasTerms)) return 3
    const aliases = words(item.keywords ?? '')
    const all = [...names,aliases,words(item.description ?? '')].join(' ')
    return hasTerms(all) ? 4 : -1
  }
  // Preserve source order within each rank without sorting or copying the roster.
  const ranks: Hit[][] = [[],[],[],[],[]]
  for (const group of [items,students]) for (const item of group) {
    const rank = score(item)
    if (rank >= 0) ranks[rank].push(item)
  }
  return ranks[0].concat(ranks[1],ranks[2],ranks[3],ranks[4])
}

// Explicitly choosing a result is always allowed. Enter must not guess which
// sibling or student two matching names or legacy codes refer to.
export function implicitHit(hits: readonly Hit[], input: string) {
  const first = hits[0]
  if (first?.route.name !== 'student') return first
  const key = canonicalCode(input)
  const exact = !!key && hitCode(first) === key
  for (let i=1;i<hits.length;i++) {
    if (exact ? hitCode(hits[i]) === key : hits[i].route.name === 'student') return
  }
  return first
}

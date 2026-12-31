// The application form shows branch names in two languages, but a branch is one
// place. Store the Arabic name, so its coordinator sees every application.
const names = [['التجمع الأول','First Settlement'],['التجمع الخامس','Fifth Settlement'],['أونلاين','Online']] as const
const stored = new Map<string,string>(names.map(([ar,en]) => [en.toLowerCase(),ar]))

export function canonicalBranch(value:string) {
  const text = value.replace(/\s+/g,' ').trim()
  return stored.get(text.toLowerCase()) ?? text
}
export function branchLabel(t:(ar:string,en:string)=>string,branch:string) {
  const known = names.find(([ar]) => ar===branch)
  return known ? t(known[0],known[1]) : branch
}

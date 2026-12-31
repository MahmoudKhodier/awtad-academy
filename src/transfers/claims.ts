import type { Academy, Entry, Lesson } from '../core/types'

export function readMoves(plan:Entry) {
  const result:{id:string;date:string;from:string;duration:number;time:string}[]=[]
  try {
    for (let i=0;plan.fields['lessons'+i];i++) {
      const rows=JSON.parse(plan.fields['lessons'+i])
      for (const [id,date,from,duration,,time] of rows) result.push({id,date,from,duration,time})
    }
    return result
  } catch { return [] }
}

/** Openings already promised to scheduled transfers. They are not lessons yet. */
export function claims(data:Academy,exceptStudent?:string):Lesson[] {
  return data.entries.flatMap(row=>{
    const {staffId,studentId}=row
    if (row.kind!=='studentTransfer' || row.fields.status!=='scheduled' || studentId===exceptStudent || !staffId || !studentId) return []
    return readMoves(row).map((m):Lesson=>({id:m.id,date:m.date,time:m.time,duration:m.duration,
      status:'scheduled',teacherId:staffId,studentIds:[studentId],activity:'online',title:'',titleEn:''}))
  })
}

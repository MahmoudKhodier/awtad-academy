import { clockAt, minutesUntil } from '../core/time.ts'

// A lesson stores only Cairo wall time. Reject skipped and repeated wall
// times for automatic bookings. A human must clarify these appointments.
export function cairoInstant(date:string,time:string) {
  const wall=Date.parse(date+'T'+time+':00Z')
  if (!Number.isFinite(wall)) return
  const instants = new Set<number>()
  for (const sample of [wall-86400000,wall+86400000]) {
    const offset=minutesUntil(date,time,clockAt(new Date(sample)))
    const ms=sample+offset*60000
    const local=clockAt(new Date(ms))
    if (local.date===date && local.time===time) instants.add(ms)
  }
  if (instants.size===1) return [...instants][0]
}

export function elapsedMinutes(date:string,time:string,now:ReturnType<typeof clockAt> & {stamp?:number}) {
  const end=cairoInstant(date,time)
  // During the repeated hour in October, the actual timestamp distinguishes
  // two identical Cairo clock readings. It also preserves sub-minute cutoffs.
  const start=now.stamp??cairoInstant(now.date,now.time)
  return start===undefined || end===undefined ?
    minutesUntil(date,time,now)-((now.stamp??0)%60000)/60000 : (end-start)/60000
}

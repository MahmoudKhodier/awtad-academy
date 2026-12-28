import type {Scheduler} from './scheduler'

export const scheduler:Scheduler|undefined=undefined

export async function exportCalendar(text:string,_title:string){
  const file=new Blob([text],{type:'text/calendar;charset=utf-8'})
  const href=URL.createObjectURL(file)
  const link=document.createElement('a')
  try{
    link.href=href
    link.download='awtad.ics'
    document.body.appendChild(link)
    link.click()
  }finally{
    link.remove()
    setTimeout(()=>URL.revokeObjectURL(href),60_000)
  }
}

import type { Activity } from '../core/types'
import type { Accent } from '../ui/palette'

// Shared by the programme picker, illustration, application and receipt.
export const activityColors = {
  online:   {hero:'#084682', arch:'#1374B9', glow:'#8FE9FC', tint:'#DFF4FF'},
  onsite:   {hero:'#095449', arch:'#0D7D61', glow:'#82F1B9', tint:'#DCF8EA'},
  football: {hero:'#442979', arch:'#6944B5', glow:'#D4B4FF', tint:'#F1EAFE'},
  camp:     {hero:'#87370E', arch:'#B95219', glow:'#FFBE97', tint:'#FFF0DC'},
  nursery:  {hero:'#862455', arch:'#B23E74', glow:'#FFAED4', tint:'#FFEBF4'},
  course:   {hero:'#2E385F', arch:'#4D5C88', glow:'#B6C7FF', tint:'#E7EEFF'},
} satisfies Record<Activity, {hero:string; arch:string; glow:string; tint:string}>

export const activityActions = {
  online: 'lessons', onsite: 'quran', football: 'games', camp: 'money', nursery: 'messages', course: 'services',
} satisfies Record<Activity, Accent>

export const accents = {
  dates: {ink:'#174FAD', pale:'#E6F0FF'},
  money: {ink:'#9B4307', pale:'#FFF0DC'},
  message: {ink:'#942451', pale:'#FFE8F2'},
}

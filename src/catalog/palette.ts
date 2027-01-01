import type { Activity } from '../core/types'
import { paired, type Accent } from '../ui/palette'

// Shared by the programme picker, illustration, application and receipt.
// hero stays dark in both schemes, behind white or onHero text. ink is text on a card or the tint.
export const activityColors = paired({
  online:   {hero:'#084682', onHero:'#DFF4FF', ink:'#084682', arch:'#1374B9', glow:'#8FE9FC', tint:'#DFF4FF'},
  onsite:   {hero:'#095449', onHero:'#DCF8EA', ink:'#095449', arch:'#0D7D61', glow:'#82F1B9', tint:'#DCF8EA'},
  football: {hero:'#442979', onHero:'#F1EAFE', ink:'#442979', arch:'#6944B5', glow:'#D4B4FF', tint:'#F1EAFE'},
  camp:     {hero:'#87370E', onHero:'#FFF0DC', ink:'#87370E', arch:'#B95219', glow:'#FFBE97', tint:'#FFF0DC'},
  nursery:  {hero:'#862455', onHero:'#FFEBF4', ink:'#862455', arch:'#B23E74', glow:'#FFAED4', tint:'#FFEBF4'},
  course:   {hero:'#2E385F', onHero:'#E7EEFF', ink:'#2E385F', arch:'#4D5C88', glow:'#B6C7FF', tint:'#E7EEFF'},
} satisfies Record<Activity, {hero:string; onHero:string; ink:string; arch:string; glow:string; tint:string}>, {
  online:   {hero:'#084682', onHero:'#DFF4FF', ink:'#A3DCF8', arch:'#1374B9', glow:'#8FE9FC', tint:'#12324A'},
  onsite:   {hero:'#095449', onHero:'#DCF8EA', ink:'#8FE6BD', arch:'#0D7D61', glow:'#82F1B9', tint:'#113A30'},
  football: {hero:'#442979', onHero:'#F1EAFE', ink:'#D9C2FF', arch:'#6944B5', glow:'#D4B4FF', tint:'#33254F'},
  camp:     {hero:'#87370E', onHero:'#FFF0DC', ink:'#FFC9A6', arch:'#B95219', glow:'#FFBE97', tint:'#452A18'},
  nursery:  {hero:'#862455', onHero:'#FFEBF4', ink:'#FFC0DD', arch:'#B23E74', glow:'#FFAED4', tint:'#472237'},
  course:   {hero:'#2E385F', onHero:'#E7EEFF', ink:'#C6D2FA', arch:'#4D5C88', glow:'#B6C7FF', tint:'#29334F'},
})

export const activityActions = {
  online: 'lessons', onsite: 'quran', football: 'games', camp: 'money', nursery: 'messages', course: 'services',
} satisfies Record<Activity, Accent>

export const accents = paired({
  dates: {ink:'#174FAD', pale:'#E6F0FF'},
  money: {ink:'#9B4307', pale:'#FFF0DC'},
  message: {ink:'#942451', pale:'#FFE8F2'},
}, {
  dates: {ink:'#A6CBFF', pale:'#1A3252'},
  money: {ink:'#FFC08F', pale:'#3F2A17'},
  message: {ink:'#FFB3D2', pale:'#45203A'},
})

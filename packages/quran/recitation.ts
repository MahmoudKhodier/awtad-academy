import { getAyah } from './reader'

const folders = {
  husary: 'Husary_64kbps',
  minshawy: 'Minshawy_Murattal_128kbps',
  alafasy: 'Alafasy_64kbps',
  'abdul-basit': 'Abdul_Basit_Murattal_64kbps',
  muaiqly: 'Maher_AlMuaiqly_64kbps',
  sudais: 'Abdurrahmaan_As-Sudais_64kbps',
  ayyoub: 'Muhammad_Ayyoub_128kbps',
  'husary-mujawwad': 'Husary_128kbps_Mujawwad',
  'husary-muallim': 'Husary_Muallim_128kbps',
} as const

export type ReciterId = keyof typeof folders
export interface Reciter {
  readonly id: ReciterId
  readonly nameAr: string
  readonly nameEn: string
}

export const reciters: readonly Reciter[] = Object.freeze([
  { id: 'husary', nameAr: 'محمود خليل الحصري', nameEn: 'Mahmoud Khalil Al-Husary' },
  { id: 'minshawy', nameAr: 'محمد صديق المنشاوي', nameEn: 'Muhammad Siddiq Al-Minshawy' },
  { id: 'alafasy', nameAr: 'مشاري راشد العفاسي', nameEn: 'Mishary Rashid Alafasy' },
  { id: 'abdul-basit', nameAr: 'عبد الباسط عبد الصمد', nameEn: 'Abdul Basit Abdus Samad' },
  { id: 'muaiqly', nameAr: 'ماهر المعيقلي', nameEn: 'Maher Al-Muaiqly' },
  { id: 'sudais', nameAr: 'عبد الرحمن السديس', nameEn: 'Abdul Rahman Al-Sudais' },
  { id: 'ayyoub', nameAr: 'محمد أيوب', nameEn: 'Muhammad Ayyoub' },
  { id: 'husary-mujawwad', nameAr: 'الحصري · مجوّد', nameEn: 'Al-Husary · Mujawwad' },
  { id: 'husary-muallim', nameAr: 'الحصري · المعلّم', nameEn: 'Al-Husary · Teaching' },
] as const)

/** Returns a URL only. A player should fetch it after the reader requests audio. */
export function recitationUrl(surah: number, ayah: number, reciterId = 'husary'): string {
  if (!getAyah(surah, ayah)) throw new RangeError('Invalid Quran reference')
  const reciter = reciters.find(r => r.id === reciterId)
  if (!reciter) throw new RangeError('Unknown reciter')
  const key = String(surah).padStart(3, '0') + String(ayah).padStart(3, '0')
  return 'https://everyayah.com/data/' + folders[reciter.id] + '/' + key + '.mp3'
}

import { hash } from 'node:crypto'
import sharp from 'sharp'

// Only these four synthetic Arabic frames were inspected. All mask positions
// are relative to the crop. Never apply them to a different layout.
export const captures = {
  accounts: {
    file: 'public-login.png',
    sha256: '62ccf537a5253a75393b53cace81fa30804b419269628fe947aec1d703652671',
    crop: [16, 287, 358, 405],
    alt: 'الحسابات الأربعة تحت «جرّب أوتاد بدون كلمة مرور»',
  },
  reading: {
    file: 'learning-reader.png',
    sha256: '726f507db535daf82e9df5456d18228dfc79909b6a392a625ab8e17b22eb1b48',
    crop: [16, 144, 358, 366],
    alt: 'أول آية من سورة الملك وزرّا «استمع للورد» و«أدوات»',
    masks: [[104, 68, 82, 24, 80, '#f5f5ff', '#cac8ea']],
  },
  teacher: {
    file: 'staff-teacher.png',
    sha256: '393ca2a232271958ae9d86fee3615d81ddcc6d7882e9be3939138a83928ef113',
    crop: [16, 79, 358, 238],
    alt: 'بطاقة حصة المعلّم وزرّا «تسجيل الحضور» و«فتح الحصة»',
    masks: [[196, 85, 147, 26, 124, '#153e7f', '#6489c4']],
  },
  office: {
    file: 'staff-requests.png',
    sha256: 'ebb98559894d0eb7e4964b32f2282c9a1a8d3363db97f5614399c8edbe61d2a7',
    crop: [16, 79, 358, 383],
    alt: 'قائمة «قيد المراجعة» وفيها طلب تغيير موعد وزرّ «مراجعة الطلب»',
    masks: [[224, 220, 111, 28, 96], [118, 253, 125, 24, 88], [50, 280, 285, 26, 212]],
  },
}

// Erase each entire line with an opaque rectangle before drawing the stripe.
function mask([left, top, width, height, stripe, background = '#e0eeff', color = '#b3ceee']) {
  const input = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${background}"/>
    <rect x="${width-stripe}" y="${(height-8)/2}" width="${stripe}" height="8" rx="4" fill="${color}"/>
  </svg>`)
  return { left, top, input }
}

export async function reviewedCrop({ file, sha256, crop, masks }, input) {
  if (hash('sha256', input) !== sha256) {
    throw Error('Unreviewed guide capture: ' + file + '. Recheck the crop and masks before building.')
  }
  const [left, top, width, height] = crop
  const picture = sharp(input).extract({ left, top, width, height })
  if (masks) picture.composite(masks.map(mask))
  return picture.webp({ lossless: true }).toBuffer()
}

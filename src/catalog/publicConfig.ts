import { digits } from '../core/time'
import { publicPhones } from './destinations'

// A dedicated, academy-approved PUBLIC destination for Sirat only. Leave empty
// until verified. Never infer it from a contact, a receipt or a staff wallet.
export const campTransferNumber: string = ''

export function campDestination(demo: boolean, configured = campTransferNumber): string | undefined {
  if (demo || typeof configured !== 'string') return
  const input = digits(configured.trim())
  if (!/^(?:0|\+20)1[0125][0-9]{8}$/.test(input)) return
  const number = input.replace(/^\+20/, '0')
  if (Object.values(publicPhones).includes('2' + number)) return
  return number
}

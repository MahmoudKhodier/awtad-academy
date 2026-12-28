import { digits } from '../core/time'

// The supported currencies have exactly two minor digits. No binary floats or FX.
export const currencies = ['EGP', 'USD'] as const
export type Currency = typeof currencies[number]
export const isCurrency = (code: string): code is Currency => code === 'EGP' || code === 'USD'
export const isAmount = (value: string) => typeof value === 'string' && /^[1-9][0-9]{0,17}$/.test(value)

/** Convert a positive decimal input to a canonical, bounded minor-unit string. */
export function minorUnits(input: string): string | undefined {
  const match = /^(\d+)(?:[.٫](\d{1,2}))?$/.exec(digits(input.trim()))
  if (!match) return
  const amount = (match[1] + (match[2] ?? '').padEnd(2, '0')).replace(/^0+/, '')
  return isAmount(amount) ? amount : undefined
}

export function decimal(value: string | bigint): string {
  const raw = String(value)
  const sign = raw.startsWith('-') ? '-' : ''
  const amount = raw.slice(sign.length).padStart(3, '0')
  return sign + amount.slice(0, -2) + '.' + amount.slice(-2)
}

export function money(value: string | bigint, currency: string): string {
  const [whole, fraction] = decimal(value).split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction + ' ' + currency
}

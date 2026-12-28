import type {Entry, T} from '../core/types'
import {digits} from '../core/time'
import {isAmount, minorUnits, money} from './money'
import {validText} from './validation'

export const networks = ['instapay','vodafone','orange','etisalat'] as const
export type Network = typeof networks[number]
export function isNetwork(value:string):value is Network {
  return networks.some(n=>value===n)
}
export function networkName(network:Network,t:T) {
  switch (network) {
    case 'instapay': return t('إنستا باي','InstaPay')
    case 'vodafone': return t('فودافون كاش','Vodafone Cash')
    case 'orange': return t('أورنج كاش','Orange Cash')
    case 'etisalat': return t('اتصالات كاش','Etisalat Cash')
  }
}

// Manager opts in per destination after checking the format with the operator.
// No free-form templates, passwords, PINs or dial strings from the database.
const menus = {vodafone:'*9#',orange:'*7115#',etisalat:'*777#'} as const
export function formats(network:Network) {
  if (network==='instapay') return []
  return network==='vodafone' ? ['menu','transfer'] : ['menu']
}
export function formatLabel(network:Network,format:string,t:T) {
  if (network==='instapay' || !formats(network).includes(format)) return t('بدون كود','No code')
  return format==='menu' ? t('قائمة المحفظة','Wallet menu')+' · '+menus[network] :
    t('تحويل بالجنيه الصحيح','Whole EGP transfer')+' · *9*7*'+t('الرقم','number')+'*'+t('المبلغ','amount')+'#'
}

const mobile = /^01[0125]\d{8}$/
export function validDestination(network:Network,value:string) {
  return isNetwork(network) && typeof value==='string' && (mobile.test(value) || (network==='instapay' &&
    /^[a-zA-Z][a-zA-Z0-9._-]{1,39}@instapay$/.test(value)))
}
export function normalizeDestination(input:string) {
  const value = digits(input.trim())
  return value.includes('@') ? value.replace(/@instapay$/i,'@instapay') :
    value.replace(/[\s()-]/g,'').replace(/^\+20/,'0')
}

// Reject alternate destinations, links, service codes and numeric secrets in the
// public description. The single validated destination is shown on its own line.
export function publicTransferText(text:string) {
  return !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>*#@:/\\]|\b(?:pin|otp|password)\b|رقم سري|الرقم السري|كلمة المرور/iu.test(text) &&
    (text.match(/\p{Nd}/gu)?.length ?? 0)<4
}
export function validTransferSettings(f:Entry['fields']) {
  if (f.network===undefined) return f.destination===undefined && f.dialFormat===undefined
  return isNetwork(f.network) && validDestination(f.network,f.destination) &&
    (f.dialFormat===undefined || formats(f.network).includes(f.dialFormat)) &&
    validText(f.name,60) && publicTransferText(f.name) &&
    (f.instructions===undefined || validText(f.instructions,300) && publicTransferText(f.instructions))
}

// Only the suffix enters component state. Treat a pasted Egyptian mobile as
// a suffix, never truncate it to the *first* four digits with maxLength.
export function walletSuffix(input:string) {
  const value = normalizeDestination(input)
  if (mobile.test(value)) return value.slice(-4)
  if (/^\d{0,4}$/.test(value)) return value
}
export function maskedWallet(last4:string) {
  return /^\d{4}$/.test(last4) ? '•••• '+last4 : ''
}
export function validPayer(name:string) {
  return name.length<=100 && /\p{L}/u.test(name) && /^[\p{L}\p{M} .’'-]+$/u.test(name)
}

export function transferTotal(amount:string,support:string) {
  const main = minorUnits(amount)
  const extra = support.trim() ? minorUnits(support) : '0'
  if (!main || !extra) return
  const total = (BigInt(main)+BigInt(extra)).toString()
  return isAmount(total) ? total : undefined
}

function preparedCode(network:Network,format:string,destination:string,amount:string) {
  if (network==='instapay' || !format) return
  if (format==='menu') return menus[network]
  // A technical upper bound, never a claim that the carrier will accept it.
  if (network==='vodafone' && format==='transfer' && amount.endsWith('00') && BigInt(amount)<=6000000n)
    return '*9*7*'+destination+'*'+amount.slice(0,-2)+'#'
}

export function transferPreview(method:Entry,amount:string | undefined,currency:string,t:T) {
  const f = method.fields
  if (method.kind!=='paymentMethod' || f.active!=='1' || !isNetwork(f.network) || !validTransferSettings(f) ||
      !amount || !isAmount(amount) || currency!=='EGP') return
  const code = preparedCode(f.network,f.dialFormat,f.destination,amount)
  const instructions = f.instructions || t('تحقّق من اسم المستلم والمبلغ قبل التأكيد مع مقدم الخدمة.',
    'Verify the recipient name and amount with your provider before confirming.')
  const lines = [
    networkName(f.network,t)===f.name ? f.name : networkName(f.network,t)+' · '+f.name,
    t('وجهة التحويل','Destination')+' · '+f.destination,
    t('المبلغ','Amount')+' · '+money(amount,currency),
    instructions,
  ]
  if (code) lines.push(f.dialFormat==='menu' ? t('قائمة المحفظة','Wallet menu') : t('كود التحويل','Transfer code'),code)
  return {destination:f.destination,code,message:lines.join('\n')}
}

// Re-check the exact same settings and amount at the external action boundary.
// Only Android DIAL receives this URI. No CALL permission or transfer API.
export function dialData(method:Entry,amount:string,currency:string,t:T,confirmedMessage:string) {
  const preview = transferPreview(method,amount,currency,t)
  if (preview?.code && preview.message===confirmedMessage) return 'tel:'+encodeURIComponent(preview.code)
}

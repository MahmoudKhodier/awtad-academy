import {digits} from '../core/time.ts'

// No 0, 1, I, L, O or U, so a code read out over the phone has one spelling.
export const alphabet = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
export const codeLength = 12
export const groupCode = (code:string) => code.replace(/(.{4})(?=.)/g,'$1-')

/** Accept the code itself, the invitation link or the whole pasted message. */
export function readCode(input:string):string|undefined {
  const text = digits(input.normalize('NFKC')).toUpperCase()
  const shape = '(['+alphabet+']{4})[-\\s]?(['+alphabet+']{4})[-\\s]?(['+alphabet+']{4})(?![A-Z0-9])'
  const found = new RegExp('ACTIVATE/'+shape).exec(text) ?? new RegExp('(?:^|[^A-Z0-9])'+shape).exec(text)
  return found ? found.slice(1).join('') : undefined
}

export type PasswordIssue = 'short'|'long'|'simple'|'personal'
// Families and teachers get a length people can remember. Office accounts can
// read every record, so they keep the longer minimum used by the server tools.
export const minimumPassword = (role:string) => role==='manager' || role==='coordinator' ? 14 : 8
const common = ['password','qwertyui','qwerty12','iloveyou','12345678','87654321','11223344','awtad','اوتاد','محمد1234','ahmed123','mohamed']
export function passwordIssue(password:string,role:string,personal:string[]=[]):PasswordIssue|undefined {
  if (password.length>256 || /[\0\r\n]/.test(password)) return 'long'
  if (password.trim().length<minimumPassword(role)) return 'short'
  const value = digits(password).toLowerCase()
  if (new Set(value).size<4 || common.some(word => value.startsWith(word)) || '01234567890123456789'.includes(value) || '98765432109876543210'.includes(value)) return 'simple'
  const plain = value.replace(/[^\p{L}\p{N}]/gu,'')
  if (personal.some(p => {
    const known = digits(p).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    return known.length>=6 && plain.includes(known)
  })) return 'personal'
}

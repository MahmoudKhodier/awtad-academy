export const validMonth = (value: string) => typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)

export function validText(value: string, max = 500) {
  return typeof value === 'string' && !!value.trim() && value.length <= max &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069<>]/.test(value) &&
    !/(?:https?:\/\/|www\.|^(?:file|data|blob|javascript|vbscript):)/i.test(value.trim()) &&
    !/(?:\p{Nd}[\s().-]*){10}/u.test(value)
}

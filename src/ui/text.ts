/** Keep authored notes aligned with their own script in either interface. */
export function textIsRtl(text: string, fallback: boolean) {
  const initial = text.match(/\p{L}/u)?.[0]
  return initial === undefined ? fallback : /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(initial)
}

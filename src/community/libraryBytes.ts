const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const codes = new Uint8Array(128)
for (let i = 0; i < alphabet.length; i++) codes[alphabet.charCodeAt(i)] = i

// Read headers at arbitrary offsets from already checked Base64. A 20 MiB
// upload need not allocate another 20 MiB on a phone to inspect a few boxes.
export class LibraryBytes {
  readonly base64: string
  readonly length: number
  constructor(base64: string, length: number) {
    this.base64 = base64
    this.length = length
  }

  at(offset: number) {
    if (offset < 0 || offset >= this.length) return NaN
    const i = Math.floor(offset * 4 / 3)
    const pair = codes[this.base64.charCodeAt(i)] * 64 + codes[this.base64.charCodeAt(i + 1)]
    return (pair >> (4 - (offset % 3) * 2)) & 255
  }

  little16(offset: number) { return this.at(offset) + this.at(offset + 1) * 256 }
  little32(offset: number) { return this.little16(offset) + this.little16(offset + 2) * 65536 }
  big32(offset: number) {
    return this.at(offset) * 16777216 + this.at(offset + 1) * 65536 + this.at(offset + 2) * 256 + this.at(offset + 3)
  }

  ascii(offset: number, size: number) {
    if (offset < 0 || offset + size > this.length) return ''
    let text = ''
    for (let i = offset; i < offset + size; ++i) text += String.fromCharCode(this.at(i))
    return text
  }
}

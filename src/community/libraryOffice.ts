import type { LibraryBytes } from './libraryBytes.ts'

export type PackagePart = { offset: number; packed: number; size: number; method: number; crc: number }
export type OfficePackage = { manifest: PackagePart; relationships: PackagePart; main: string }

// Read a bounded, single-disk Open XML ZIP directory. A ZIP signature alone
// cannot distinguish a worksheet, slide deck, Word file or ordinary archive.
// No files are extracted to disk. The service also checks the XML declarations.
export function officePackage(data: LibraryBytes, ext: 'docx' | 'pptx'): OfficePackage | undefined {
  if (data.little32(0) !== 0x04034b50) return
  let end = data.length - 22
  const first = Math.max(0, end - 65535)
  while (end >= first && data.little32(end) !== 0x06054b50) end--
  if (end < first || end + 22 + data.little16(end + 20) !== data.length || data.little32(end + 4)) return
  const count = data.little16(end + 10)
  const directory = data.little32(end + 16)
  if (count < 3 || count > 8192 || count !== data.little16(end + 8) ||
      directory + data.little32(end + 12) !== end) return
  const main = ext === 'docx' ? 'word/document.xml' : 'ppt/presentation.xml'
  const parts = new Map<string, PackagePart>()
  const spans: { start: number; end: number }[] = []
  let pos = directory
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || data.little32(pos) !== 0x02014b50) return
    const flags = data.little16(pos + 8), method = data.little16(pos + 10)
    const crc = data.little32(pos + 16), packed = data.little32(pos + 20), size = data.little32(pos + 24)
    const length = data.little16(pos + 28), start = data.little32(pos + 42)
    const next = pos + 46 + length + data.little16(pos + 30) + data.little16(pos + 32)
    // Only plain stored/deflated parts, optional descriptors and UTF-8 names.
    if ((flags & ~0x80e) || (method !== 0 && method !== 8) || (method === 0 && packed !== size) ||
        data.little16(pos + 34) || size === 0xffffffff || length < 1 || length > 512 || next > end) return
    const name = data.ascii(pos + 46, length).toLowerCase()
    if (parts.has(name) || /[\\:\x00-\x1f]|^\/|(^|\/)\.\.?(\/|$)|(^|\/)(activex\/|vba|macros\/)/.test(name) ||
        name.startsWith(ext === 'docx' ? 'ppt/' : 'word/')) return
    if (start + 30 > directory || data.little32(start) !== 0x04034b50 ||
        flags !== data.little16(start + 6) || method !== data.little16(start + 8) ||
        length !== data.little16(start + 26) || data.ascii(start + 30, length) !== data.ascii(pos + 46, length)) return
    const offset = start + 30 + length + data.little16(start + 28)
    let finish = offset + packed
    if (flags & 8) {
      if (data.little32(finish) === 0x08074b50) finish += 4
      if (data.little32(finish) !== crc || data.little32(finish + 4) !== packed || data.little32(finish + 8) !== size) return
      finish += 12
    } else if (data.little32(start + 14) !== crc || data.little32(start + 18) !== packed ||
        data.little32(start + 22) !== size) return
    if (finish > directory) return
    spans.push({ start, end: finish })
    parts.set(name, { offset, packed, size, method, crc })
    pos = next
  }
  if (pos !== end) return
  // Unlisted or overlapping local parts must not change the meaning of the directory.
  spans.sort((a, b) => a.start - b.start)
  if (spans.some((s, i) => s.start !== (i ? spans[i - 1].end : 0)) || spans[count - 1].end !== directory) return
  const manifest = parts.get('[content_types].xml')
  const relationships = parts.get('_rels/.rels')
  if (!manifest?.size || !relationships?.size || !parts.get(main)?.size ||
      manifest.size > 1024 * 1024 || relationships.size > 1024 * 1024) return
  return { manifest, relationships, main }
}

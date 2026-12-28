// The reader, picker, preview and server all use the same canonical MIME types.
// A device's MIME aliases may help select a file, never decide its content.
export const inlineTypes = ['application/pdf', 'image/jpeg', 'image/png']
const openXml = 'application/vnd.openxmlformats-officedocument.'
export const libraryFormats = [
  { mime: 'application/pdf', ext: 'pdf', kind: 'pdf' },
  { mime: 'image/jpeg', ext: 'jpg', kind: 'image', suffixes: ['jpeg', 'jpe'], aliases: ['image/jpg'] },
  { mime: 'image/png', ext: 'png', kind: 'image' },
  { mime: openXml + 'wordprocessingml.document', ext: 'docx', kind: 'office' },
  { mime: openXml + 'presentationml.presentation', ext: 'pptx', kind: 'office' },
  { mime: 'audio/mpeg', ext: 'mp3', kind: 'audio', aliases: ['audio/mp3', 'audio/x-mp3'] },
  { mime: 'audio/wav', ext: 'wav', kind: 'audio', aliases: ['audio/x-wav', 'audio/wave', 'audio/vnd.wave'] },
  { mime: 'audio/mp4', ext: 'm4a', kind: 'audio', aliases: ['audio/x-m4a', 'audio/m4a'] },
  { mime: 'audio/ogg', ext: 'ogg', kind: 'audio', suffixes: ['oga', 'opus'], aliases: ['application/ogg', 'audio/opus'] },
] as const
export type LibraryFormat = typeof libraryFormats[number]
export const libraryTypes = libraryFormats.map(f => f.mime)
export const libraryFormat = (mime: string) => libraryFormats.find(f => f.mime === mime)

const suffixes = (f: LibraryFormat): string[] => [f.ext, ...('suffixes' in f ? f.suffixes : [])]
const aliases = (f: LibraryFormat): string[] => [f.mime, ...('aliases' in f ? f.aliases : [])]

export function pickerTypes(audioOnly: boolean, web: boolean) {
  return libraryFormats.filter(f => !audioOnly || f.kind === 'audio')
    .flatMap(f => [...aliases(f), ...(web ? suffixes(f).map(ext => '.' + ext) : [])])
}

export function safeLibraryName(name: string) {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 240 &&
    !/[\x00-\x1f\x7f/\\<>:\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(name)
}

export function formatForName(name: string) {
  if (!safeLibraryName(name)) return
  const suffix = /^.+\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase()
  if (suffix) return libraryFormats.find(f => suffixes(f).includes(suffix))
}

export function selectedFormat(name: string, reportedMime?: string) {
  const format = formatForName(name)
  const mime = reportedMime?.toLowerCase().split(';')[0].trim()
  if (format && (!mime || mime === 'application/octet-stream' || aliases(format).includes(mime) ||
      (format.kind === 'office' && mime === 'application/zip'))) return format
}

import { audioCheck } from './libraryAudio.ts'
import { LibraryBytes } from './libraryBytes.ts'
import { inlineTypes, libraryFormat, type LibraryFormat } from './libraryFormats.ts'
import { officePackage, type OfficePackage } from './libraryOffice.ts'

export const maxBytes = 1536 * 1024
export const maxLibraryBytes = 20 * 1024 * 1024

// Check the native file's signature as well as its declared content type before
// previewing, saving or exporting a copy. Never infer a download suffix from its name.
export const attachmentInfo = (dataUrl:string) => inspect(dataUrl,maxBytes,false)
export const libraryInfo = (dataUrl:string) => inspect(dataUrl,maxLibraryBytes,true)

type FileInfo = { mime: string; ext: LibraryFormat['ext']; bytes: number; base64: string; office?: OfficePackage }
function inspect(dataUrl:string, limit:number, library:boolean): FileInfo | undefined {
  // Open XML uses substantially longer MIME names than PDF and images.
  const maxHeader = library ? 112 : 40
  if (!dataUrl || typeof dataUrl!=='string' || dataUrl.length > Math.ceil(limit / 3) * 4 + maxHeader) return
  const comma = dataUrl.indexOf(',')
  if (comma <= 0 || comma > maxHeader || !dataUrl.startsWith('data:') || dataUrl.slice(comma - 7, comma) !== ';base64') return
  const mime = dataUrl.slice(5, comma - 7)
  const format = libraryFormat(mime)
  if (!format || (!library && !inlineTypes.includes(mime))) return
  const base64 = dataUrl.slice(comma + 1)
  if (!base64 || base64.length % 4) return
  // Bound the input to each expression on mobile JS engines.
  const end=base64.length-4
  for (let pos=0;pos<end;pos+=32768) {
    if (/[^a-zA-Z0-9+/]/.test(base64.slice(pos,Math.min(end,pos+32768)))) return
  }
  if (!/^[a-zA-Z0-9+/]{2,4}={0,2}$/.test(base64.slice(end))) return
  const bytes = base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
  if (bytes > limit || (base64.endsWith('==') ? !/[AQgw]==$/.test(base64) :
    base64.endsWith('=') && !/[AEIMQUYcgkosw048]=$/.test(base64))) return
  const info = { mime, ext: format.ext, bytes, base64 }
  if (format.kind === 'office') {
    const office = officePackage(new LibraryBytes(base64, bytes), format.ext)
    if (office) return { ...info, office }
    return
  }
  if (format.kind === 'audio') {
    if (audioCheck[format.ext](new LibraryBytes(base64, bytes))) return info
    return
  }
  if ((format.ext === 'pdf' && /^JVBERi[0-3]/.test(base64)) ||
      (format.ext === 'jpg' && base64.startsWith('/9j/')) ||
      (format.ext === 'png' && /^iVBORw0KGg[o-r]/.test(base64))) return info
}


import type { Entry, Mutation } from '../core/types'
import { libraryInfo, maxBytes, maxLibraryBytes } from './attachment.ts'
import { formatForName, inlineTypes, libraryFormat, libraryTypes } from './libraryFormats.ts'

export type LibraryUpload={key:string; attachment:string}
export { libraryTypes }
export const libraryKey=(key:string)=>typeof key==='string' && /^book-[a-z0-9-]{6,96}$/.test(key)

export function validLibraryFile(fields:Entry['fields']) {
  const {fileKey,fileMime,fileBytes,fileName}=fields
  const size=Number(fileBytes)
  // Older PDFs and images sometimes lack a suffix. Keep those references
  // readable, while checking every new Office/audio filename against its MIME.
  return libraryKey(fileKey) && libraryTypes.includes(fileMime) && !!fileName?.trim() &&
    (inlineTypes.includes(fileMime) || formatForName(fileName)?.mime === fileMime) &&
    Number.isSafeInteger(size) && size>0 && size<=maxLibraryBytes && String(size)===fileBytes
}

export function validPhotoFile(fields:Entry['fields']) {
  return validLibraryFile(fields) && fields.fileMime==='image/jpeg' && fields.fileName==='training.jpg' &&
    Number(fields.fileBytes)<=maxBytes
}

export function validFileMaterial(fields: Entry['fields']) {
  return fields.attachment === undefined && fields.url === undefined && validLibraryFile(fields) &&
    (fields.type === 'book' || fields.type === 'file' ||
      (fields.type === 'recording' && libraryFormat(fields.fileMime)?.kind === 'audio'))
}

export function fileDetails(attachment:string,fileKey:string,fileName:string) {
  const info=libraryInfo(attachment)
  if (!info || !libraryKey(fileKey) || formatForName(fileName)?.mime !== info.mime) throw new Error('INVALID')
  return {fileKey,fileName,fileMime:info.mime,fileBytes:String(info.bytes)}
}

export function matchesFile(fields:Entry['fields'],attachment:string) {
  return matchesInfo(fields, libraryInfo(attachment))
}

function matchesInfo(fields: Entry['fields'], info: ReturnType<typeof libraryInfo>) {
  return !!info && validLibraryFile(fields) && fields.fileMime===info.mime && fields.fileBytes===String(info.bytes)
}

// Each upload belongs to one resource or private photo. The reference and bytes
// are committed together. An assignment only copies small file metadata.
export function libraryUpload(changes:Mutation[],attachment:string):LibraryUpload|undefined {
  const checked = inspectUpload(changes, attachment)
  if (checked) return {key: checked.key, attachment}
}

export function inspectUpload(changes: Mutation[], attachment: string) {
  const m=changes[0]
  if (changes.length !== 1 || m.collection !== 'entries') return
  const {kind, fields} = m.record
  if (!(kind === 'resource' && validFileMaterial(fields)) && !(kind === 'trainingPhoto' && validPhotoFile(fields))) return
  const info = libraryInfo(attachment)
  if (!info || !matchesInfo(fields, info) || formatForName(fields.fileName)?.mime !== info.mime) return
  return {key: fields.fileKey, info}
}

export function sameFile(a:Entry['fields'],b:Entry['fields']) {
  return a.fileKey===b.fileKey && a.fileBytes===b.fileBytes && a.fileMime===b.fileMime
}

export function referencesFile(e:Entry,key:string) {
  if (e.kind==='trainingPhoto') return !e.fields.withdrawn && e.fields.fileKey===key && validPhotoFile(e.fields)
  return (e.kind==='resource' || e.kind==='shared') && e.fields.fileKey===key && validLibraryFile(e.fields)
}

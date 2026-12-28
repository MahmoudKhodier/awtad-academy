import { crc32, inflateRawSync } from 'node:zlib'
import type { Academy, Actor, Mutation } from '../src/core/types.ts'
import type { OfficePackage, PackagePart } from '../src/community/libraryOffice.ts'
import { inspectUpload, libraryKey, referencesFile, sameFile } from '../src/community/libraryFile.ts'
import { photoAvailable } from '../src/community/training.ts'
import { canReadEntry } from './entries.ts'
import { allow, check } from './errors.ts'
import type { Store } from './store.ts'
import { id, object } from './validation.ts'

// Read only the two small package declarations. Never expand a whole archive,
// load a remote relationship or invoke a document viewer to infer its format.
function packageXml(bytes: Buffer, part: PackagePart) {
  const source = bytes.subarray(part.offset, part.offset + part.packed)
  const xml = part.method === 8 ? inflateRawSync(source, { maxOutputLength: part.size }) : source
  if (xml.length !== part.size || crc32(xml) !== part.crc) return ''
  const bom = xml.readUInt16LE()
  const encoding = bom === 0xfeff ? 'utf-16le' : bom === 0xfffe ? 'utf-16be' : 'utf-8'
  const text = new TextDecoder(encoding, { fatal: true }).decode(xml).replace(/<!--[\s\S]*?-->/g, '')
  return /<!|macroEnabled|vbaProject|activeX/i.test(text) ? '' : text
}

function declaredOfficeType(bytes: Buffer, parts: OfficePackage, mime: string) {
  try {
    const types = packageXml(bytes, parts.manifest)
    const rels = packageXml(bytes, parts.relationships)
    const declared = types.match(/<(?:[\w.-]+:)?Override\s[^<>]*>/g)?.some(tag =>
      /\sPartName\s*=\s*["']([^"']+)["']/.exec(tag)?.[1] === '/' + parts.main &&
      /\sContentType\s*=\s*["']([^"']+)["']/.exec(tag)?.[1] === mime + '.main+xml')
    const targets = rels.match(/<(?:[\w.-]+:)?Relationship\s[^<>]*>/g)?.filter(tag =>
      /\sType\s*=\s*["']https?:\/\/[^"']+\/officeDocument["']/.test(tag))
    return !!declared && targets?.length === 1 && !/\sTargetMode\s*=\s*["']External["']/i.test(targets[0]) &&
      /\sTarget\s*=\s*["']\/?([^"']+)["']/.exec(targets[0])?.[1] === parts.main
  } catch {
    return false
  }
}

// Called after record and branch authorization in the same SQLite transaction.
// Grants come from visible resource records, never from possession of a file key.
export function updateLibrary(store:Store,actor:Actor,before:Academy,after:Academy,changes:Mutation[],attachment?:string) {
  const upload=attachment===undefined?undefined:inspectUpload(changes,attachment)
  check(attachment===undefined || upload,'Choose a valid library file matching this material.')
  if (upload) {
    check(!store.db.prepare('SELECT 1 FROM library_files WHERE id=?').get(upload.key),'Choose the file again.')
    const { info } = upload
    const bytes = Buffer.from(info.base64, 'base64')
    check(!info.office || declaredOfficeType(bytes, info.office, info.mime), 'Choose a standard Word or PowerPoint file.')
    store.db.prepare('INSERT INTO library_files (id,data) VALUES (?,?)').run(upload.key,bytes)
  }
  const replaced=new Set<string>()
  for (const m of changes) {
    if (m.collection!=='entries' || (m.record.kind!=='resource' && m.record.kind!=='trainingPhoto')) continue
    const entry=m.record, key=entry.fields.fileKey
    const old=before.entries.find(e=>e.id===entry.id)
    if (old?.fields.fileKey && old.fields.fileKey!==key) replaced.add(old.fields.fileKey)
    if (!key || key===upload?.key) continue
    // A private photo must be a fresh, dedicated upload. Do not let a file
    // from a book (or another athlete) supply its bytes.
    allow(entry.kind==='resource')
    allow(before.entries.some(e=>e.kind==='resource' && referencesFile(e,key) && canReadEntry(actor,e,before) &&
      sameFile(e.fields,entry.fields)))
    check(store.db.prepare('SELECT 1 FROM library_files WHERE id=? AND length(data)=?').get(key,Number(entry.fields.fileBytes)),
      'The original file is unavailable.')
  }
  for (const key of replaced) {
    if (!after.entries.some(e=>referencesFile(e,key))) store.db.prepare('DELETE FROM library_files WHERE id=?').run(key)
  }
}

export function readLibrary(store:Store,visible:Academy,request:unknown) {
  check(object(request) && id(request.entryId) && typeof request.fileKey==='string' && libraryKey(request.fileKey))
  const key=request.fileKey
  const row=visible.entries.find(e=>e.id===request.entryId && referencesFile(e,key))
  allow(row && (row.kind!=='trainingPhoto' || photoAvailable(visible,row)))
  const value=store.db.prepare('SELECT data FROM library_files WHERE id=?').get(key)?.data
  check(value instanceof Uint8Array && value.byteLength===Number(row.fields.fileBytes),'Library file unavailable.')
  return {attachment:'data:'+row.fields.fileMime+';base64,'+Buffer.from(value).toString('base64')}
}

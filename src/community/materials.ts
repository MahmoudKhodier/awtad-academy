import type { Entry } from '../core/types'
import { libraryTypes, validFileMaterial } from './libraryFile.ts'
import { attachmentInfo } from './attachment.ts'
import { create, validText, type Workspace } from './model.ts'

export const types = ['book', 'file', 'link', 'recording', 'exam'] as const
export type Material = typeof types[number]
export { attachmentInfo, maxBytes } from './attachment.ts'
export const formats = libraryTypes

export function checkedUrl(raw: string) {
  if (!raw || !/^https:\/\/[^/\\?#]/i.test(raw) || /[\s\\<>"\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(raw) ||
    raw.split(/[/?#]/)[2]?.includes('@') || raw.length > 2048) return
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password && url.href.length <= 2048)
      return { host: url.host, href: url.href }
  } catch {
    return
  }
}

export function materialType(fields: Entry['fields']): Material {
  const type = fields.type as Material
  return types.includes(type) ? type : fields.attachment ? 'file' : 'link'
}

export function validMaterial(fields: Entry['fields']) {
  if (!fields.title?.trim() || !validText(fields.title, 160) || !validText(fields.description || '') ||
      !validText(fields.fileName || '', 240)) return false
  if (fields.type && !types.includes(fields.type as Material)) return false
  const type = materialType(fields)
  if (fields.fileKey!==undefined || fields.fileMime!==undefined || fields.fileBytes!==undefined)
    return validFileMaterial(fields)
  if (fields.attachment) return !fields.url && (type === 'book' || type === 'file') && !!attachmentInfo(fields.attachment)
  return type !== 'file' && !!checkedUrl(fields.url)
}

export function assignable(entry: Entry) {
  return entry.kind === 'resource' && entry.fields.approved === '1' &&
    materialType(entry.fields) !== 'exam' && validMaterial(entry.fields)
}

export function content(fields: Entry['fields']) {
  const { title, description = '', url, fileName, attachment, fileKey, fileMime, fileBytes } = fields
  // Whitelist the public copy. In particular, omit source IDs and staff-only metadata.
  return {
    type: materialType(fields), title, description,
    ...(fileKey && {fileKey, fileMime, fileBytes, fileName}),
    ...(url && { url }), ...(attachment && { attachment, fileName: fileName || '' }),
  }
}

export function assignmentBatch(w: Workspace, studentId: string, ids: string[], note: string, uid: (prefix: string) => string) {
  if (!w.teacher && !w.office || (w.actor.role === 'coordinator' && w.actor.branchScope !== undefined) ||
      !ids.length || ids.length > 6 ||
      new Set(ids).size !== ids.length || !validText(note)) return []
  const student = w.students.find(s => s.id === studentId)
  const selected = w.resources.filter(e => ids.includes(e.id))
  if (!student || ids.length !== selected.length || !selected.every(assignable)) return []
  return selected.map(resource => create(w.actor, uid, 'shared', { studentId, staffId: student.teacherId },
    { ...content(resource.fields), note: note.trim() }))
}

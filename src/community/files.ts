import { Platform } from 'react-native'
import { launchImageLibraryAsync } from 'expo-image-picker'
import { getDocumentAsync, type DocumentPickerAsset } from 'expo-document-picker'
import * as FS from 'expo-file-system/legacy'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as Sharing from 'expo-sharing'
import { uid } from '../core/time'
import { libraryInfo, maxLibraryBytes } from './attachment'
import { fileDetails } from './libraryFile'
import { inlineTypes, pickerTypes, safeLibraryName, selectedFormat } from './libraryFormats'
import { attachmentInfo, maxBytes } from './materials'
export { playLibraryAudio, type LibraryPlayer } from './libraryPlayer'

async function read(asset: DocumentPickerAsset, bytes: number) {
  if (asset.file) {
    const file = asset.file.slice(0, bytes)
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1])
      reader.onerror = reader.onabort = () => reject(new Error('read'))
      reader.readAsDataURL(file)
    })
  }
  return FS.readAsStringAsync(asset.uri, { encoding: 'base64', position: 0, length: bytes })
}

async function reduceImage(uri: string, width = 1600) {
  const ctx = ImageManipulator.manipulate(uri)
  try {
    const image = await ctx.resize({ width }).renderAsync()
    try {
      const copy = await image.saveAsync({ format: SaveFormat.JPEG, base64: true, compress: 0.82 })
      if (Platform.OS === 'web') URL.revokeObjectURL(copy.uri)
      else if (FS.cacheDirectory && copy.uri.startsWith(FS.cacheDirectory))
        await FS.deleteAsync(copy.uri, { idempotent: true }).catch(() => {})
      return 'data:image/jpeg;base64,' + copy.base64
    } finally {
      if (Platform.OS === 'web' && 'uri' in image && typeof image.uri === 'string') URL.revokeObjectURL(image.uri)
      image.release()
    }
  } finally {
    ctx.release()
  }
}

export async function pickPhoto() {
  const result = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, exif: false })
  const image = result.assets?.[0]
  if (!image) return
  try {
    if ((image.fileSize || 0) > 20 * 1024 * 1024 || !(image.width > 0 && image.height > 0)) throw new Error('size')
    // Strip camera metadata and avoid sharing an original filename from the device.
    const scale = Math.min(1, 1800 / Math.max(image.height, image.width))
    const attachment = await reduceImage(image.uri, Math.max(1, Math.round(scale * image.width)))
    if (!attachmentInfo(attachment)) throw new Error('size')
    return { attachment, fileName: 'photo.jpg' }
  } finally {
    if (Platform.OS === 'web' && image.uri.startsWith('blob:')) URL.revokeObjectURL(image.uri)
  }
}

export async function pickFile(library = false, audioOnly = false) {
  // Receipts and ordinary messages must never inherit the library picker.
  const type = library ? pickerTypes(audioOnly, Platform.OS === 'web') : inlineTypes
  const result = await getDocumentAsync({ type, base64: false, copyToCacheDirectory: true })
  const asset = result.assets?.[0]
  if (!asset) return
  try {
    let size = asset.file?.size ?? asset.size
    if (size === undefined || (library && !asset.file)) {
      const info = await FS.getInfoAsync(asset.uri)
      if (!info.exists || info.isDirectory) throw new Error('read')
      size = info.size
    }
    if (!Number.isSafeInteger(size) || size <= 0) throw new Error('empty')
    if (size > maxLibraryBytes) throw new Error('size')
    if (library) {
      if (!safeLibraryName(asset.name)) throw new Error('name')
      if (/\.(docm?|pptm?|ppsx?|dotx?)$/i.test(asset.name)) throw new Error('office')
      const format = selectedFormat(asset.name, asset.mimeType)
      if (!format || (audioOnly && format.kind !== 'audio')) throw new Error('format')
      const attachment = 'data:' + format.mime + ';base64,' + await read(asset, size)
      const info = libraryInfo(attachment)
      if (!info || info.bytes !== size) throw new Error(format.kind === 'office' ? 'office' : 'format')
      return { attachment, fileName: asset.name, reduced: false }
    }
    const large = size > maxBytes
    const bytes = await read(asset, large ? 12 : size)
    const dataUrl = inlineTypes.map(mime => 'data:' + mime + ';base64,' + bytes).find(value => attachmentInfo(value))
    if (!dataUrl) throw new Error('format')
    if (large && dataUrl.startsWith('data:application/pdf')) throw new Error('size')
    const attachment = large ? await reduceImage(asset.uri) : dataUrl
    if (!attachmentInfo(attachment)) throw new Error('size')
    const fileName = large ? asset.name.replace(/\.[^.]+$/, '') + '.jpg' : asset.name
    return { attachment, fileName, reduced: large }
  } finally {
    if (Platform.OS === 'web') URL.revokeObjectURL(asset.uri)
    else if (library && FS.cacheDirectory && asset.uri.startsWith(FS.cacheDirectory + 'DocumentPicker/'))
      await FS.deleteAsync(asset.uri, { idempotent: true }).catch(() => {})
  }
}

export async function pickLibraryFile(audioOnly = false) {
  const file=await pickFile(true, audioOnly)
  if (!file) return
  return {data:file.attachment, fields:fileDetails(file.attachment,uid('book'),file.fileName)}
}

export async function exportFile(attachment: string, dialogTitle: string, library=false, isCurrent = () => true) {
  const info = library ? libraryInfo(attachment) : attachmentInfo(attachment)
  if (!info) throw new Error('format')
  if (!isCurrent()) return
  const name = uid('awtad') + '.' + info.ext
  if (Platform.OS === 'web') {
    const bytes = new Uint8Array(info.bytes)
    for (let pos=0;pos<info.base64.length;pos+=32768) {
      const part=atob(info.base64.slice(pos,pos+32768))
      for (let i=0;i<part.length;i++) bytes[pos*3/4+i]=part.charCodeAt(i)
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes], { type: info.mime }))
    a.download = name
    try {
      document.body.appendChild(a)
      a.click()
    } finally {
      a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
    }
    return
  }
  if (!FS.cacheDirectory || !(await Sharing.isAvailableAsync())) throw new Error('unavailable')
  if (!isCurrent()) return
  const uri = FS.cacheDirectory + name
  let shared = false
  const remove = () => FS.deleteAsync(uri, { idempotent: true }).catch(() => {})
  try {
    await FS.writeAsStringAsync(uri, info.base64, { encoding: 'base64' })
    if (!isCurrent()) return
    await Sharing.shareAsync(uri, { mimeType: info.mime, dialogTitle })
    shared = true
  } finally {
    // Give the receiving Android app time to read an explicitly shared copy.
    if (!shared) await remove()
    else if (library) setTimeout(remove, 15 * 60 * 1000)
  }
}

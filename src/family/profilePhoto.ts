import {Platform} from 'react-native'
import {launchImageLibraryAsync} from 'expo-image-picker'
import {ImageManipulator, SaveFormat} from 'expo-image-manipulator'
import {cacheDirectory, deleteAsync} from 'expo-file-system/legacy'
import {portraitCrop, portraitUri} from './profile'

function revoke(uri: string) {
  if (Platform.OS === 'web' && uri.startsWith('blob:')) URL.revokeObjectURL(uri)
}

async function discardCopy(uri: string) {
  if (Platform.OS === 'web') return revoke(uri)
  // Limit cleanup to Expo's temporary files. Never delete a library URI.
  if (cacheDirectory && uri.startsWith(cacheDirectory) &&
      /^(?:ImagePicker|ImageManipulator)\/[\w-]+\.\w+$/.test(uri.slice(cacheDirectory.length))) {
    await deleteAsync(uri, {idempotent: true}).catch(() => {})
  }
}

export async function choosePortrait() {
  const result = await launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: false, exif: false, base64: false,
  })
  if (result.canceled) return
  const asset = result.assets[0]
  try {
    const crop = portraitCrop(asset.width, asset.height)
    const local = Platform.OS === 'web' ? asset.uri.startsWith('blob:') : /^(file:\/\/\/|content:\/\/)/.test(asset.uri)
    if (!local || !crop || (asset.type && asset.type !== 'image') ||
        (asset.mimeType && !/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(asset.mimeType)) ||
        (asset.fileSize ?? 0) > 20 * 1024 * 1024) throw new Error('Invalid photo')

    const context = ImageManipulator.manipulate(asset.uri)
    try {
      const edge = Math.min(384, crop.width)
      const image = await context.crop(crop).resize({width: edge, height: edge}).renderAsync()
      try {
        const copy = await image.saveAsync({format: SaveFormat.JPEG, compress: 0.82, base64: true})
        await discardCopy(copy.uri)
        const uri = portraitUri(copy.base64)
        if (!uri) throw new Error('Invalid JPEG')
        return uri
      } finally {
        if (Platform.OS === 'web' && 'uri' in image && typeof image.uri === 'string') revoke(image.uri)
        image.release()
      }
    } finally { context.release() }
  } finally { await discardCopy(asset.uri) }
}

import { PixelRatio, Platform } from 'react-native';
import type Svg from 'react-native-svg';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { boardImage, type SaveResult } from './BoardImage';
import type { Artwork } from './ink';

export function captureBoard(svg: Svg, _art: Artwork) {
  return boardImage(svg, Platform.OS === 'ios' ? PixelRatio.get() : 1);
}

export async function saveBoardImage(uri: string, title: string): Promise<SaveResult> {
  const data = uri.slice(uri.indexOf(',') + 1);
  const name = 'awtad-board-' + Date.now();
  if (Platform.OS === 'android') {
    const saf = FS.StorageAccessFramework;
    const folder = await saf.requestDirectoryPermissionsAsync();
    if (!folder.granted) return 'cancelled';
    const file = await saf.createFileAsync(folder.directoryUri, name, 'image/png');
    await saf.writeAsStringAsync(file, data, { encoding: 'base64' });
    return 'saved';
  }
  if (!FS.cacheDirectory || !(await Sharing.isAvailableAsync())) throw new Error('Export unavailable');
  const file = FS.cacheDirectory + name + '.png';
  await FS.writeAsStringAsync(file, data, { encoding: 'base64' });
  await Sharing.shareAsync(file, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: title });
  // The iOS share sheet offers Save to Files but does not report cancellation.
  return 'dialog';
}

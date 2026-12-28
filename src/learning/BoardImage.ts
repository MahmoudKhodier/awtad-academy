import { attachmentInfo, maxBytes } from '../community/attachment';
import { boardHeight, boardWidth } from './ink';

export type SaveResult = 'saved' | 'cancelled' | 'dialog' | 'download';

type Snapshot = {
  toDataURL: (callback: (data: string) => void, options: { width: number; height: number }) => void;
};

function snapshot(svg: Snapshot, width: number): Promise<string> {
  return new Promise((resolve, reject) => {
    // The native module can return without a callback when its view disappears.
    const timer = setTimeout(() => reject(new Error('Board image timed out')), 10000);
    try {
      svg.toDataURL(data => {
        clearTimeout(timer);
        const encoded = typeof data === 'string' ? data.replace(/\s/g, '') : '';
        if (!encoded.startsWith('iVBORw0KGgo')) reject(new Error('Missing board image'));
        else resolve(encoded);
      }, { width, height: width * boardHeight / boardWidth });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

/** iOS renders in points, Android and the web in physical pixels. */
export async function boardImage(svg: Snapshot, scale = 1) {
  for (const target of [1600, 1000, 700]) {
    const width = Math.round(target / scale / 50) * 50;
    const data = await snapshot(svg, width);
    if (data.length > maxBytes * 4 / 3) continue;
    const uri = 'data:image/png;base64,' + data;
    if (attachmentInfo(uri)?.mime === 'image/png') return uri;
    throw new Error('Invalid board image');
  }
  throw new Error('Board image too large');
}

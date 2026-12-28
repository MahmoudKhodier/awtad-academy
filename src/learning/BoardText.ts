import { getAyahByKey, type Ayah } from '../../packages/quran';
import { boardHeight, boardWidth, type Artwork, type Caption, type Point } from './ink';

/** SVG and Canvas default to LTR even when the first strong letter is Arabic. */
export function textDirection(text: string) {
  return /^[^A-Za-z\u0621-\u064a\u0671]*[\u0621-\u064a\u0671]/.test(text) ? 'rtl' : 'ltr';
}

// Use one stable layout on every device. Count vowel marks as part of their
// base letter and keep words intact, including all Uthmani pause marks.
function advance(char: string) {
  if (/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/.test(char)) return 0;
  if (char === ' ') return 0.32;
  if (/[اأإآٱلرزئىijltf.,:!|']/.test(char)) return 0.41;
  if (/[دذوؤة]/.test(char)) return 0.53;
  if (/[سشصضطظكMWmw@%]/.test(char)) return 1.03;
  if (/[A-Z]/.test(char)) return 0.79;
  if (/[a-z0-9\u0621-\u064a]/.test(char)) return 0.65;
  return 1.12;
}

function units(value: string) {
  let width = 0;
  for (const char of value) width += advance(char);
  return width;
}

function wrap(text: string, limit: number) {
  const lines: string[] = [];
  let line = '', width = 0;
  for (const word of text.split(' ')) {
    const next = units(word);
    if (line && width + advance(' ') + next > limit) {
      lines.push(line);
      line = '';
      width = 0;
    }
    if (line) { line += ' '; width += advance(' '); }
    line += word;
    width += next;
  }
  lines.push(line);
  return lines;
}

export function ayahLayout(verse: Ayah) {
  const top = verse.bismillah ? 92 : 20;
  const room = boardHeight - top - 58;
  for (let size = 64; ; size -= 2) {
    const lines = wrap(verse.text, 900 / size);
    const step = Math.ceil(size * 1.85);
    if (lines.length * step <= room || size <= 14) {
      return { lines, size, step, first: top + Math.round(size * 1.22), bottom: top + step * lines.length };
    }
  }
}

export function captionLayout({ at, text }: Caption) {
  // A single uninterrupted label can be wider than the sheet. Fit it without
  // splitting a grapheme, then wrap the remaining words on spaces.
  const longest = Math.max(1, ...text.split(' ').map(units));
  let size = Math.min(52, Math.floor(900 / longest));
  let lines = wrap(text, 900 / size);
  while (lines.length * Math.ceil(size * 1.6) > boardHeight - 16 && size > 10) {
    size -= 2;
    lines = wrap(text, 900 / size);
  }
  const step = Math.ceil(size * 1.6);
  const halfWidth = Math.ceil(Math.max(...lines.map(units)) * size / 2) + 12;
  const halfHeight = Math.ceil(step * lines.length / 2);
  const x = Math.max(halfWidth + 8, Math.min(boardWidth - halfWidth - 8, at[0]));
  const y = Math.max(halfHeight + 8, Math.min(boardHeight - halfHeight - 8, at[1]));
  return { x, y, size, step, lines, halfWidth, halfHeight, first: y - halfHeight + Math.round(size * 1.1) };
}

export function positionCaption(label: Caption, at: Point): Caption {
  const { x, y } = captionLayout({ ...label, at });
  // Dragging a label pins it at the learner's chosen position.
  return { text: label.text, ink: label.ink, at: [x, y] };
}

/** Add text can be activated without tapping a location, e.g. with a keyboard. */
export function placeCaption(art: Artwork, label: Caption): Caption {
  const verse = art.ayah && getAyahByKey(art.ayah);
  const top = verse ? ayahLayout(verse).bottom : 14;
  const bottom = verse ? 566 : boardHeight - 8;
  const { halfHeight, halfWidth } = captionLayout(label);
  const boxes = art.labels.map(captionLayout).sort((a, b) => a.y - b.y);
  for (const x of [boardWidth / 2, boardWidth - halfWidth - 8, halfWidth + 8]) {
    let y = top + halfHeight + 8;
    for (const box of boxes) {
      if (Math.abs(x - box.x) >= halfWidth + box.halfWidth) continue;
      if (y + halfHeight + 4 <= box.y - box.halfHeight) break;
      y = Math.max(y, box.y + box.halfHeight + halfHeight + 4);
    }
    if (y + halfHeight <= bottom) return { ...label, at: [x, y], auto: true };
  }
  return { ...positionCaption(label, [boardWidth / 2, bottom - halfHeight]), auto: true };
}

/** Keep previously auto-placed text readable when an ayah is added or replaced. */
export function withAyah(art: Artwork, ayah?: string): Artwork {
  const next = { ...art, ayah };
  if (!ayah || !art.labels.some(label => label.auto)) return next;
  const occupied = art.labels.filter(label => !label.auto);
  const labels = art.labels.map(label => {
    if (!label.auto) return label;
    const placed = placeCaption({ ...next, labels: occupied }, label);
    occupied.push(placed);
    return placed;
  });
  return { ...next, labels };
}

export function captionAt(labels: Caption[], [x, y]: Point) {
  for (let i = labels.length - 1; i >= 0; --i) {
    const box = captionLayout(labels[i]);
    if (Math.abs(x - box.x) <= box.halfWidth && Math.abs(y - box.y) <= box.halfHeight) return i;
  }
  return -1;
}

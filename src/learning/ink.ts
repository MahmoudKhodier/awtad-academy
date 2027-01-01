import { getAyahByKey, spokenWords, type Ayah } from '../../packages/quran';

export const boardWidth = 1000;
export const boardHeight = 620;
export const strokeLimit = 280;
export const labelLimit = 48;
export const textLimit = 80;
export const widths = [3, 6, 11, 18] as const;
export const papers = ['plain', 'lined', 'grid'] as const;
// A board is a picture shared with others. Keep its paper light in every theme.
export const sheet = { paper: '#FFFEF9', forest: '#0A514F', ink: '#172846', muted: '#52637A' } as const;
export const inks = {
  black: '#203530',
  green: '#146148',
  blue: '#235FA5',
  violet: '#7544AD',
  red: '#AF3543',
  ochre: '#AD5C16',
  teal: '#047782',
} as const;

// More luminous pigments stay recognisable over text at low opacity.
export const markers: Record<Ink, string> = {
  black: '#425453', green: '#30CC69', blue: '#4195FF', violet: '#AE77FF',
  red: '#FF606D', ochre: '#FFCB04', teal: '#10C8CA',
};
export const palette = Object.keys(inks) as Ink[];
export type Ink = keyof typeof inks;
export type Width = typeof widths[number];
export type Paper = typeof papers[number];
export type Tool = 'pen' | 'highlighter' | 'text' | 'eraser';
export type Stroke = { ink: Ink; width: Width; points: number[]; marker?: true };
export type Caption = { text: string; ink: Ink; at: Point; auto?: true };
export type Artwork = {
  strokes: Stroke[];
  labels: Caption[];
  paper: Paper;
  ayah?: string;
  highlight: number[];
  covered: number[];
};
export type Board = { version: 1; note: string; art: Artwork };
export type Point = [number, number];
export const noInk = (): Artwork => ({ strokes: [], labels: [], paper: 'lined', highlight: [], covered: [] });

export function hasDrawing(art: Artwork) {
  return !!(art.strokes.length || art.labels.length || art.ayah);
}

export function clearDrawing({ ayah, ...art }: Artwork): Artwork {
  return { ...art, strokes: [], labels: [] };
}

export function hasContent(board: Board) {
  const { highlight, covered } = board.art;
  return !!(board.note.trim() || hasDrawing(board.art) || highlight.length || covered.length);
}

export function strokeWidth(stroke: Stroke) {
  return stroke.marker ? stroke.width * 4 + 10 : stroke.width;
}

function validCoordinate(n: number, i: number) {
  return Number.isInteger(n) && n >= 0 && n <= (i % 2 ? boardHeight : boardWidth);
}

function validStroke(value: Stroke) {
  return value && palette.includes(value.ink) && widths.includes(value.width) &&
    (value.marker === undefined || value.marker === true) && Array.isArray(value.points) &&
    value.points.length >= 2 && value.points.length <= 480 && value.points.length % 2 === 0 &&
    value.points.every(validCoordinate);
}

function validCaption(value: Caption) {
  return value && palette.includes(value.ink) && typeof value.text === 'string' &&
    value.text.trim().length > 0 && value.text.length <= textLimit &&
    Array.isArray(value.at) && value.at.length === 2 && value.at.every(validCoordinate);
}

export function restoreBoard(raw: unknown, ayah: Ayah): Board {
  const saved = raw as Partial<Board> | undefined;
  if (!saved || saved.version !== 1 || !saved.art) return { version: 1, note: '', art: noInk() };
  const words = new Set(spokenWords(ayah).map(w => w.number).filter(Boolean));
  const valid = (indices: unknown) => Array.isArray(indices)
    ? Array.from(new Set<number>(indices.filter(i => words.has(i)))) : [];
  const art = saved.art;
  const inserted = art.ayah && getAyahByKey(art.ayah)?.key;
  return {
    version: 1,
    note: typeof saved.note === 'string' ? saved.note.slice(0, 2000) : '',
    art: {
      strokes: Array.isArray(art.strokes) ? art.strokes.filter(validStroke).slice(0, strokeLimit)
        .map(({ ink, width, points, marker }) => ({ ink, width, points, ...(marker && { marker }) })) : [],
      labels: Array.isArray(art.labels) ? art.labels.filter(validCaption).slice(0, labelLimit)
        .map(({ at, text, ink, auto }) => ({ at, text, ink, ...(auto === true && { auto }) })) : [],
      paper: papers.includes(art.paper) ? art.paper : 'lined',
      ...(inserted && { ayah: inserted }),
      highlight: valid(art.highlight), covered: valid(art.covered),
    },
  };
}

/** Store coordinates in one fixed aspect ratio so phone/desktop rotation never skews writing. */
export function pointAt(x: number, y: number, width: number, height: number): Point | undefined {
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return;
  return [
    Math.max(0, Math.min(boardWidth, Math.round(x / width * boardWidth))),
    Math.max(0, Math.min(boardHeight, Math.round(y / height * boardHeight))),
  ];
}

export function addPoint(points: number[], [x, y]: Point): number[] {
  const length = points.length;
  if (length && Math.hypot(x - points[length - 2], y - points[length - 1]) < 2.4) return points;
  // Keep a long stroke under the native database record limit while preserving its newest points.
  const path = length < 480 ? points : points.filter((_, idx) => idx % 4 < 2);
  return path.concat(x, y);
}

export function strokePath(points: readonly number[]) {
  if (points.length < 4) return '';
  let path = 'M' + points[0] + ' ' + points[1];
  for (let i = 2; i < points.length - 2; i += 2) {
    const cx = (points[i] + points[i + 2]) / 2;
    const cy = (points[i + 1] + points[i + 3]) / 2;
    path += 'Q' + points[i] + ' ' + points[i + 1] + ' ' + cx + ' ' + cy;
  }
  return path + 'L' + points[points.length - 2] + ' ' + points[points.length - 1];
}

function nearSegment(x: number, y: number, ax: number, ay: number, dx: number, dy: number, radius: number) {
  const d = dx * dx + dy * dy;
  const fraction = d ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / d)) : 0;
  const rx = ax + fraction * dx - x, ry = ay + fraction * dy - y;
  return rx * rx + ry * ry <= radius * radius;
}

/** Hit-test the whole eraser sweep, including crossings between two sparse samples. */
function meets(stroke: Stroke, [x, y]: Point, [fromX, fromY]: Point) {
  const p = stroke.points;
  const radius = 18 + strokeWidth(stroke) / 2;
  const ex = x - fromX, ey = y - fromY;
  if (nearSegment(p[0], p[1], fromX, fromY, ex, ey, radius)) return true;
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], ay = p[i - 1], dx = p[i] - ax, dy = p[i + 1] - ay;
    if (nearSegment(x, y, ax, ay, dx, dy, radius)) return true;
    if (!ex && !ey) continue;
    if (nearSegment(p[i], p[i + 1], fromX, fromY, ex, ey, radius) ||
        nearSegment(fromX, fromY, ax, ay, dx, dy, radius)) return true;
    const cross = dx * ey - dy * ex;
    if (!cross) continue;
    const a = ((fromX - ax) * ey - (fromY - ay) * ex) / cross;
    const b = ((fromX - ax) * dy - (fromY - ay) * dx) / cross;
    if (a >= 0 && a <= 1 && b >= 0 && b <= 1) return true;
  }
  return false;
}

export function erase(strokes: Stroke[], point: Point, previous: Point = point) {
  const keep = strokes.filter(s => !meets(s, point, previous));
  return keep.length === strokes.length ? strokes : keep;
}

export function toggleBrush(art: Artwork, brush: 'covered' | 'highlight', index: number): Artwork {
  const marked = art[brush];
  const next = marked.includes(index) ? marked.filter(v => v !== index) : [...marked, index];
  return { ...art, [brush]: next };
}

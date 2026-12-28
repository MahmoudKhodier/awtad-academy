import { getAyahByKey } from '../../packages/quran';
import { ayahLayout, captionLayout } from './BoardText';
import {
  boardHeight, boardWidth, inks, markers, strokePath, strokeWidth, type Caption, type Paper, type Stroke,
} from './ink';
import { color } from './ui';

// The interactive SVG and exported image share the same geometry, layers and font metrics.
export type Shape =
  | { kind: 'rect'; x: number; y: number; width: number; height: number; fill: string }
  | { kind: 'path'; d: string; stroke: string; strokeWidth: number; strokeOpacity: number }
  | { kind: 'dot'; cx: number; cy: number; r: number; fill: string; fillOpacity: number }
  | { kind: 'text'; x: number; y: number; size: number; font: string; fill: string; text: string };

const grid = Array.from({ length: 19 }, (_, i) => 'M' + ((i + 1) * 50) + ' 10V610').join('') +
  Array.from({ length: 13 }, (_, i) => 'M20 ' + (10 + i * 50) + 'H980').join('');

export function background(paper: Paper, ayah?: string): Shape[] {
  const shapes: Shape[] = [{ kind: 'rect', x: 0, y: 0, width: boardWidth, height: boardHeight, fill: color.paper }];
  if (paper === 'grid') {
    shapes.push({ kind: 'path', d: grid, stroke: '#D7E6E0', strokeWidth: 2, strokeOpacity: 1 });
  } else if (paper === 'lined') {
    shapes.push(
      { kind: 'path', d: 'M30 100H970M30 200H970M30 300H970M30 400H970M30 500H970',
        stroke: '#CFDFD7', strokeWidth: 2.4, strokeOpacity: 1 },
      { kind: 'path', d: 'M920 32V588', stroke: '#EDD5AC', strokeWidth: 2.2, strokeOpacity: 1 },
    );
  }
  const verse = ayah && getAyahByKey(ayah);
  if (!verse) return shapes;
  const layout = ayahLayout(verse);
  shapes.push({ kind: 'rect', x: 0, y: 0, width: boardWidth, height: layout.bottom, fill: color.paper });
  if (verse.bismillah) shapes.push({ kind: 'text', x: 500, y: 62, size: 42, font: 'AwtadQuran',
    fill: color.forest, text: verse.bismillah });
  layout.lines.forEach((text, i) => shapes.push({
    kind: 'text', x: 500, y: layout.first + i * layout.step, size: layout.size, font: 'AwtadQuran', fill: color.ink, text,
  }));
  shapes.push(
    { kind: 'rect', x: 361, y: 570, width: 278, height: 48, fill: color.paper },
    { kind: 'text', x: 500, y: 602, size: 24, font: 'AwtadMedium', fill: color.muted, text: verse.key + ' · Tanzil.net' },
  );
  return shapes;
}

export function captions(labels: Caption[]): Shape[] {
  return labels.flatMap(label => {
    const { x, lines, first, size, step } = captionLayout(label);
    return lines.map((text, i): Shape => ({
      kind: 'text', x, y: first + i * step, size, font: 'AwtadMedium', fill: inks[label.ink], text,
    }));
  });
}

export function trace(stroke: Stroke): Shape {
  const paint = (stroke.marker ? markers : inks)[stroke.ink];
  const opacity = stroke.marker ? 0.42 : 1;
  const width = strokeWidth(stroke);
  if (stroke.points.length === 2) {
    return { kind: 'dot', cx: stroke.points[0], cy: stroke.points[1], r: width / 2, fill: paint, fillOpacity: opacity };
  }
  return { kind: 'path', d: strokePath(stroke.points), stroke: paint, strokeWidth: width, strokeOpacity: opacity };
}

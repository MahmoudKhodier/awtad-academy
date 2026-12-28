import type Svg from 'react-native-svg';
import { background, captions, trace } from './BoardScene';
import { boardImage, type SaveResult } from './BoardImage';
import { textDirection } from './BoardText';
import { boardHeight, boardWidth, type Artwork } from './ink';

// react-native-svg's web toDataURL serializes a detached SVG image. That
// image loses the loaded Quran font. Paint the same scene in the document
// that owns those fonts and render directly at the target aspect ratio.
export async function captureBoard(_svg: Svg, art: Artwork) {
  const shapes = [...background(art.paper, art.ayah), ...art.strokes.map(trace), ...captions(art.labels)];
  await document.fonts.ready;
  return boardImage({
    toDataURL(done, { width, height }) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Cannot create board image');
      ctx.scale(width / boardWidth, height / boardHeight);
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const shape of shapes) {
        ctx.globalAlpha = 1;
        switch (shape.kind) {
          case 'rect':
            ctx.fillStyle = shape.fill;
            ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
            break;
          case 'path':
            ctx.strokeStyle = shape.stroke;
            ctx.lineWidth = shape.strokeWidth;
            ctx.globalAlpha = shape.strokeOpacity;
            ctx.stroke(new Path2D(shape.d));
            break;
          case 'dot':
            ctx.fillStyle = shape.fill;
            ctx.globalAlpha = shape.fillOpacity;
            ctx.beginPath();
            ctx.arc(shape.cx, shape.cy, shape.r, 0, Math.PI * 2);
            ctx.fill();
            break;
          case 'text':
            ctx.font = shape.size + 'px ' + shape.font;
            ctx.direction = textDirection(shape.text);
            ctx.fillStyle = shape.fill;
            ctx.fillText(shape.text, shape.x, shape.y);
            break;
        }
      }
      done(canvas.toDataURL('image/png').split(',')[1]);
    },
  });
}

export async function saveBoardImage(uri: string, _title: string): Promise<SaveResult> {
  const link = document.createElement('a');
  link.href = uri;
  link.download = 'awtad-board-' + Date.now() + '.png';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
  return 'download';
}

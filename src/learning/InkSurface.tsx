import React, { memo, useRef, useState } from 'react';
import { type GestureResponderEvent, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText, TSpan } from 'react-native-svg';
import { getAyahByKey } from '../../packages/quran';
import { sheet,
  addPoint, boardHeight, boardWidth, erase, pointAt, strokeLimit,
  type Artwork, type Caption, type Ink, type Paper, type Point, type Stroke, type Tool, type Width,
} from './ink';
import { captionAt, positionCaption, textDirection } from './BoardText';
import { background, captions, trace, type Shape } from './BoardScene';
import { color, useUI } from './ui';

interface InkProps {
  art: Artwork;
  tool: Tool;
  ink: Ink;
  width: Width;
  onEnd: (art: Artwork) => void;
  onText: (at: Point, index: number) => void;
  svgRef: React.Ref<Svg>;
}

type Gesture =
  | { mode: 'ink'; stroke: Stroke }
  | { mode: 'erase'; strokes: Stroke[]; previous: Point }
  | { mode: 'text'; index: number; start: Point; labels?: Caption[] };

/** One responder covers the whole surface, including the text and empty paper. */
export function InkSurface({ art, tool, ink, width, onEnd, onText, svgRef }: InkProps) {
  const { t } = useUI();
  const size = useRef({ width: 0, height: 0 });
  const [preview, setPreview] = useState<Gesture>();
  const live = useRef<Gesture | undefined>(undefined);

  function draw(event: GestureResponderEvent, first = false) {
    const { locationX, locationY, touches } = event.nativeEvent;
    if (touches.length > 1) return;
    const point = pointAt(locationX, locationY, size.current.width, size.current.height);
    if (!point) return;
    if (first) {
      if (tool === 'text') {
        live.current = { mode: 'text', index: captionAt(art.labels, point), start: point };
      } else if (tool === 'eraser') {
        live.current = { mode: 'erase', strokes: art.strokes, previous: point };
      } else {
        if (art.strokes.length >= strokeLimit) return;
        live.current = { mode: 'ink', stroke: { ink, width, points: [], ...(tool === 'highlighter' && { marker: true }) } };
      }
    }
    const before = live.current;
    if (!before) return;
    if (before.mode === 'ink') {
      const points = addPoint(before.stroke.points, point);
      if (before.stroke.points === points) return;
      live.current = { mode: 'ink', stroke: { ...before.stroke, points } };
    } else if (before.mode === 'erase') {
      const remaining = erase(before.strokes, point, before.previous);
      live.current = { mode: 'erase', strokes: remaining, previous: point };
      if (remaining === before.strokes) return;
    } else {
      const label = art.labels[before.index];
      const dx = point[0] - before.start[0], dy = point[1] - before.start[1];
      if (!label || (!before.labels && Math.hypot(dx, dy) * size.current.width / boardWidth < 5)) return;
      const labels = art.labels.slice();
      labels[before.index] = positionCaption(label, [label.at[0] + dx, label.at[1] + dy]);
      live.current = { ...before, labels };
    }
    setPreview(live.current);
  }

  function finish(cancelled = false) {
    const final = live.current;
    live.current = undefined;
    setPreview(undefined);
    if (final?.mode === 'ink' && final.stroke.points.length) {
      onEnd({ ...art, strokes: [...art.strokes, final.stroke] });
    } else if (final?.mode === 'erase' && final.strokes !== art.strokes) {
      onEnd({ ...art, strokes: final.strokes });
    } else if (final?.mode === 'text') {
      if (final.labels) onEnd({ ...art, labels: final.labels });
      else if (!cancelled) onText(final.start, final.index);
    }
  }

  const verse = art.ayah && getAyahByKey(art.ayah);
  const description = [t('مساحة الكتابة بالقلم', 'Handwriting area'), verse && verse.text,
    ...art.labels.map(l => l.text)].filter(Boolean).join(' · ');
  return (
    <View testID="learn-ink" focusable={true} accessibilityRole="image" accessibilityLabel={description}
      style={[styles.surface, Platform.OS === 'web' && webCanvas]}
      onLayout={e => { size.current = e.nativeEvent.layout; }}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
      onResponderGrant={event => {
        draw(event, true);
        // On Android the focusable responder must also block the parent ScrollView.
        return true;
      }} onResponderMove={event => draw(event)}
      onResponderTerminationRequest={() => false} onResponderTerminate={() => finish(true)}
      onResponderRelease={event => { draw(event); finish(); }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg ref={svgRef} width="100%" height="100%" viewBox={'0 0 ' + boardWidth + ' ' + boardHeight}>
          <Background paper={art.paper} ayah={art.ayah} />
          <Traces strokes={preview?.mode === 'erase' ? preview.strokes : art.strokes} />
          {preview?.mode === 'ink' && <Trace stroke={preview.stroke} />}
          <Captions labels={(preview?.mode === 'text' && preview.labels) || art.labels} />
        </Svg>
      </View>
    </View>
  );
}

const webCanvas = { touchAction: 'none', userSelect: 'none', cursor: 'crosshair' } as unknown as ViewStyle;

function figure(shape: Shape, index: number) {
  switch (shape.kind) {
    case 'rect':
      return <Rect key={index} x={shape.x} y={shape.y} width={shape.width} height={shape.height} fill={shape.fill} />;
    case 'path':
      return <Path key={index} d={shape.d} stroke={shape.stroke} strokeWidth={shape.strokeWidth}
        strokeOpacity={shape.strokeOpacity} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
    case 'dot':
      return <Circle key={index} cx={shape.cx} cy={shape.cy} r={shape.r} fill={shape.fill} fillOpacity={shape.fillOpacity} />;
    case 'text': {
      // The native TSpan with inlineSize uses platform text shaping. Per-glyph
      // SVG paths split Arabic letters and their vowel marks.
      const web = Platform.OS === 'web';
      return (
        <SvgText key={index} x={web ? shape.x : shape.x - boardWidth} y={shape.y}
          {...(web ? { direction: textDirection(shape.text) } : {})}
          textAnchor="middle" fontFamily={shape.font} fontSize={shape.size} fill={shape.fill}>
          {web ? shape.text : <TSpan inlineSize={boardWidth * 2}>{shape.text}</TSpan>}
        </SvgText>
      );
    }
  }
}

const Background = memo(function Background({ paper, ayah }: { paper: Paper; ayah?: string }) {
  return <G>{background(paper, ayah).map(figure)}</G>;
});

const Captions = memo(function Captions({ labels }: { labels: Caption[] }) {
  return <G>{captions(labels).map(figure)}</G>;
});

const Traces = memo(function Traces({ strokes }: { strokes: Stroke[] }) {
  return <G>{strokes.map((stroke, i) => <Trace key={i} stroke={stroke} />)}</G>;
});

const Trace = memo(function Trace({ stroke }: { stroke: Stroke }) {
  return figure(trace(stroke), 0);
});

const styles = StyleSheet.create({
  surface: {
    width: '100%', aspectRatio: boardWidth / boardHeight, backgroundColor: sheet.paper,
    borderWidth: 1, borderColor: '#A5C2B5', borderRadius: 14, overflow: 'hidden',
  },
});

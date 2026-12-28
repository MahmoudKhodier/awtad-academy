import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { color } from './ui';

/** Pencil-thin geometric end marks for the surah heading. */
export function MarginStar({ flip = false }: { flip?: boolean }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ transform: [{ scaleX: flip ? -1 : 1 }], width: 78, maxWidth: '26%', flexShrink: 1 }}>
      <Svg width="100%" height={28} viewBox="0 0 78 28">
        <Path d="M1 14 H45 M21 10 H38 L43 14 38 18 H21" stroke="#D9BD80"
          strokeWidth={0.9} strokeLinecap="round" fill="none" />
        <Path d="M45 14 L49 11 53 14 49 17 Z" fill="#BA8B40" />
        <G stroke="#B1823D" strokeWidth={1} fill="none">
          <Rect x={56} y={7} width={14} height={14} rx={1.4} />
          <Rect x={56} y={7} width={14} height={14} rx={1.4} transform="rotate(45 63 14)" />
        </G>
        <Circle cx={63} cy={14} r={3.5} fill={color.action} />
      </Svg>
    </View>
  );
}

export function PageCorner({ bottom = false, right = false }: { bottom?: boolean; right?: boolean }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute', [bottom ? 'bottom' : 'top']: 7, [right ? 'right' : 'left']: 7,
        transform: [{ scaleX: right ? -1 : 1 }, { scaleY: bottom ? -1 : 1 }],
      }}>
      <Svg viewBox="0 0 36 36" width={32} height={32}>
        <Path d="M34 1H11 Q1 1 1 11 V34 M1 20 L7 14 V10 L10 7 H14 L20 1 M7 14 L12 19 L19 12 L14 7"
          stroke="#B78942" strokeWidth={1} fill="none" strokeLinejoin="round" opacity={0.85} />
        <Path d="M9.5 11.5 L12 9 14.5 11.5 12 14 Z" fill="#B78942" />
      </Svg>
    </View>
  );
}

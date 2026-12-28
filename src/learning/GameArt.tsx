import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import type { Game } from './types';
import { color, useUI } from './ui';

const violet = '#8155ED';
const shadow = '#49249B';
const sun = '#FFBE38';
const shine = '#FFE994';
const aqua = '#48D4C5';
const gameBackground: Record<Game, string> = {
  missing: '#FFEDBE',
  match: '#E5DCFF',
  order: '#D9EFFF',
  next: '#FFE2DF',
  listen: '#CEF5E9',
};
const star = 'M0 -9 Q1 -1 8 0 Q1 1 0 9 Q-1 1 -8 0 Q-1 -1 0 -9Z';
const hidden = { accessibilityElementsHidden: true, 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' as const };

/** The same illustration identifies the game on its selector and question sheet. */
export function GameArt({ game, size = 40 }: { game: Game; size?: number }) {
  const { ar } = useUI();
  return (
    <View {...hidden} pointerEvents="none" style={{ width: size, height: size,
      transform: ar && (game === 'next' || game === 'order') ? [{ scaleX: -1 }] : undefined }}>
      <Svg width={size} height={size} viewBox="0 0 56 56">
        <Rect width={56} height={56} rx={16} fill={gameBackground[game]} />
        <Ellipse cx={28} cy={49} rx={20} ry={3} fill="#DED4FB" />
        {game === 'missing' && <>
          <G transform="rotate(-13 24 27)">
            <Rect x={6} y={7} width={33} height={38} rx={5} fill={shadow} />
            <Rect x={6} y={5} width={33} height={37} rx={5} fill={violet} />
            <Path d="M13 14H31 M13 21H24 M13 28H18" stroke="white" strokeWidth={3} strokeLinecap="round" />
          </G>
          <Path d="M38 36L48 47" stroke={shadow} strokeWidth={9} strokeLinecap="round" />
          <Path d="M39 36L49 46" stroke="#FFA725" strokeWidth={6} strokeLinecap="round" />
          <Circle cx={32} cy={29} r={13} fill="#D8FFF6" stroke={shadow} strokeWidth={4} />
          <Circle cx={32} cy={28} r={12} fill="none" stroke={sun} strokeWidth={4} />
          <Path d={star} transform="translate(32 28)" fill="#14A99B" />
        </>}
        {game === 'match' && <>
          <G transform="rotate(-16 19 29)">
            <Rect x={5} y={11} width={27} height={35} rx={5} fill="#C37115" />
            <Rect x={5} y={8} width={27} height={35} rx={5} fill={sun} />
            <Rect x={9} y={12} width={19} height={27} rx={3} stroke={shine} strokeWidth={2} fill="none" />
          </G>
          <G transform="rotate(11 34 29)">
            <Rect x={20} y={9} width={28} height={38} rx={6} fill={shadow} />
            <Rect x={20} y={6} width={28} height={38} rx={6} fill={violet} />
            <Path d="M34 12L45 25 34 38 23 25Z" fill="#B99CFF" />
            <Path d={star} fill="white" transform="translate(34 25)" />
          </G>
        </>}
        {game === 'order' && <>
          <Path d="M9 23Q13 13 24 12" fill="none" stroke={shadow} strokeWidth={3} strokeLinecap="round" />
          <Path d="M20 6L27 12 20 18" fill="none" stroke={shadow} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          <Rect x={4} y={33} width={17} height={14} rx={4} fill="#189888" />
          <Rect x={4} y={30} width={17} height={13} rx={4} fill={aqua} />
          <Rect x={18} y={22} width={18} height={25} rx={4} fill={shadow} />
          <Rect x={18} y={19} width={18} height={24} rx={4} fill={violet} />
          <Rect x={33} y={11} width={18} height={36} rx={4} fill="#D58118" />
          <Rect x={33} y={8} width={18} height={35} rx={4} fill={sun} />
          <Path d={star} transform="translate(42 20) scale(.78)" fill="white" />
        </>}
        {game === 'next' && <>
          <Path d="M29 47V8" stroke={shadow} strokeWidth={5} strokeLinecap="round" />
          <Path d="M8 10H40L51 19 40 28H8Z" fill={shadow} stroke={shadow} strokeWidth={3} strokeLinejoin="round" />
          <Path d="M8 7H40L51 16 40 25H8Z" fill={violet} stroke={violet} strokeWidth={3} strokeLinejoin="round" />
          <Path d="M23 11L29 16 23 21 M32 11L38 16 32 21" stroke="white" strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M39 31H14L6 37 14 43H39Z" fill={sun} stroke={sun} strokeWidth={2} strokeLinejoin="round" />
        </>}
        {game === 'listen' && <>
          <Path d="M8 35V27A20 20 0 0 1 48 27V35" stroke={shadow} strokeWidth={7} fill="none" />
          <Path d="M8 33V25A20 20 0 0 1 48 25V33" stroke={violet} strokeWidth={6} fill="none" />
          <Rect x={3} y={26} width={14} height={21} rx={6} fill={sun} />
          <Rect x={39} y={26} width={14} height={21} rx={6} fill={sun} />
          <Rect x={12} y={24} width={7} height={25} rx={3.5} fill={shadow} />
          <Rect x={37} y={24} width={7} height={25} rx={3.5} fill={shadow} />
          <Path d="M23 31V37 M28 26V42 M33 30V38" stroke="#17A899" strokeWidth={3} strokeLinecap="round" />
        </>}
      </Svg>
    </View>
  );
}

export function GameReward() {
  return (
    <View {...hidden} pointerEvents="none">
      <Svg width={120} height={70} viewBox="0 0 120 70">
        <Ellipse cx={60} cy={64} rx={28} ry={3} fill="#F6D389" />
        <Path d="M39 14H24C24 30 32 36 46 36 M81 14H96C96 30 88 36 74 36" stroke="#E09015" fill="none" strokeWidth={5} strokeLinejoin="round" />
        <Path d="M54 40H66V52H54Z" fill="#DA8014" />
        <Path d="M37 9H83C83 33 76 45 60 45S37 33 37 9Z" fill={sun} />
        <Path d="M42 15Q43 33 53 38" fill="none" stroke={shine} strokeWidth={4} strokeLinecap="round" />
        <Rect x={34} y={6} width={52} height={7} rx={3.5} fill="#FFCC4C" />
        <Path d={star} fill="white" transform="translate(60 26) scale(1.3)" />
        <Rect x={44} y={49} width={32} height={9} rx={4} fill={violet} />
        <Rect x={39} y={55} width={42} height={8} rx={4} fill={shadow} />
        <Path d={star} fill={color.play} transform="translate(18 40)" />
        <Path d={star} fill={aqua} transform="translate(107 18) scale(.8)" />
        <Circle cx={91} cy={47} r={3.5} fill={sun} />
        <Circle cx={10} cy={12} r={3} fill={aqua} />
      </Svg>
    </View>
  );
}

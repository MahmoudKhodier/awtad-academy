import React, { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { PracticeScene } from './types';
import { useUI } from './ui';

type Scene = Exclude<PracticeScene, 'lanterns'>;
type Props = { scene: Scene; count: number; target: number; compact: boolean };
const skies = {
  flowers: ['#6EB7BD', '#F5E6B8', '#F4C387'],
  palms: ['#C77E68', '#FFCC89', '#FFE5A3'],
  stars: ['#142143', '#243D66', '#427A86'],
};
const star = 'M0 -32 Q4 -5 26 0 Q4 5 0 32 Q-4 5 -26 0 Q-4 -5 0 -32Z';

function Flower({ filled, index }: { filled: boolean; index: number }) {
  const shade = ['#FFAB83', '#FFE29D', '#FFCFDB'][index % 3];
  return <>
    <Path d="M0 0Q-6 -23 0 -56 M-2 -20Q-21 -20 -26 -36Q-9 -35 -2 -20 M-2 -11Q12 -31 26 -25Q20 -11 -2 -11"
      fill="#80B07A" stroke="#B3CC80" strokeWidth={3} strokeLinecap="round" />
    {filled ? <G transform="translate(0 -60)">
      {[0, 60, 120, 180, 240, 300].map(angle => <Ellipse key={angle} transform={'rotate(' + angle + ')'}
        cy={-15} rx={10.5} ry={14} fill={shade} stroke="#FFEACB" strokeWidth={1.8} />)}
      <Circle r={11} fill="#B54E3B" /><Circle r={7} fill="#FFBD4B" />
    </G> : <Path d="M0 -42Q-16 -47 -9 -62Q0 -58 0 -53Q4 -62 12 -65Q15 -47 0 -42Z"
      fill="#AEC787" stroke="#D9DF9D" strokeWidth={2} />}
  </>;
}

function Palm({ filled }: { filled: boolean }) {
  return <G transform={filled ? 'scale(1)' : 'scale(.73)'}>
    <Path d="M-6 1Q4 -39 -2 -80L4 -80Q11 -30 7 1Z" fill={filled ? '#925336' : '#526651'} stroke="#E0A562" strokeWidth={1.6} />
    {[-13, -25, -38, -49, -62].map(y => <Path key={y} transform={'translate(2 ' + y + ')'} d="M-4 0L0 3L5 -1"
      fill="none" stroke="#D8A063" strokeWidth={2.4} />)}
    <G transform="translate(1 -75)">
      {[-120, -85, -50, -18, 26, 65, 107].map((a, i) => <G key={a} transform={'rotate(' + a + ')'}>
        <Path d="M0 2Q-12 -23 5 -38Q3 -25 7 -21L5 -20L9 -13L6 -13L6 -8Z"
          fill={filled ? i % 2 ? '#21745B' : '#145641' : '#71896B'} />
        <Path d="M0 0Q-5 -17 3 -34" fill="none" stroke={filled ? '#83B369' : '#9AAB7A'} strokeWidth={1.8} />
      </G>)}
      {filled && [[-8,6],[-4,11],[-8,15],[8,8],[11,13],[7,16]].map(([cx,cy]) =>
        <Ellipse key={cx + '-' + cy} cx={cx} cy={cy} rx={3.5} ry={4.8} fill="#FFB750" />)}
    </G>
  </G>;
}

export function PracticeLandscape({ scene, count, target, compact }: Props) {
  const id = 'garden' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const { ar, n, t } = useUI();
  const sky = skies[scene];
  const night = scene === 'stars';
  const oasis = scene === 'palms';
  const positions = Array.from({ length: target }, (_, i) => {
    const p = target === 1 ? .5 : i / (target - 1);
    return [83 + 594 * p, night ? 98 + 28 * Math.cos(2.5 * Math.PI * p) : 222 + 16 * Math.sin(2 * Math.PI * p)];
  });
  return <View accessible accessibilityRole="image" testID={'learn-scene-' + scene}
    accessibilityLabel={t('مرات التكرار المكتملة ', 'Completed repeats ') + n(count) + t(' من ', ' of ') + n(target)}
    style={{ width: '100%', aspectRatio: 760 / (compact ? 260 : 300), borderRadius: 17, overflow: 'hidden', backgroundColor: sky[0] }}>
    <Svg viewBox="0 0 760 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id={id} x1="0%" x2="0%" y1="0%" y2="100%">
          {sky.map((color, i) => <Stop key={i} stopColor={color} offset={i * 47 + '%'} />)}
        </LinearGradient>
        <RadialGradient id={id + 'halo'}>
          <Stop offset="0%" stopColor="#FFEAA0" stopOpacity={.88} />
          <Stop offset="100%" stopColor="#FFDB84" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={760} height={300} fill={'url(#' + id + ')'} />
      <G transform={ar ? 'translate(760 0) scale(-1 1)' : 'translate(0 0)'}>
        {night ? Array.from({ length: 68 }, (_, i) => <Circle key={i} cx={(i * 131 + 19) % 760}
          cy={(i * i * 23 + 4 * i) % 166} r={i % 4 === 0 ? 1.8 : .95} fill="#E4F4FC" opacity={.48 + .14 * (i % 4)} />)
          : <>
            <Circle cx={575} cy={79} r={95} fill={'url(#' + id + 'halo)'} />
            <Circle cx={575} cy={79} r={37} fill="#FFF3C9" />
            {[[-5, 57], [116, 90], [434, 65], [642, 105]].map(([x, y]) => <Path key={x}
              transform={'translate(' + x + ' ' + y + ')'} d="M0 0Q19 -14 36 -10Q58 -37 85 -14Q136 -18 155 0Z"
              fill="#FFF6DA" opacity={.55} />)}
            {[0, 1, 2].map(i => <Path key={i} transform={'translate(' + (278 + i * 32) + ' ' + (52 + i % 2 * 19) + ')'}
              stroke="#345E58" strokeWidth={2.5} fill="none" d="M0 0Q10 -1 14 5Q17 -4 29 -6" />)}
          </>}
        <Path d="M0 156L93 114L181 150L237 116L348 167L476 130L532 164L660 133L760 156V300H0Z"
          fill={night ? '#325976' : oasis ? '#C4845C' : '#7DABA0'} />
        <Path d="M0 175Q156 129 299 181T576 167Q661 142 760 170V300H0Z"
          fill={night ? '#1D3E59' : oasis ? '#DB9F68' : '#589782'} />
        <Path d="M0 188Q190 174 382 200T760 189V300H0Z" fill={night ? '#17314A' : oasis ? '#F4C889' : '#32755F'} />
        {night && <>
          <Path d="M0 221Q228 188 397 212T760 205V300H0Z" fill="#26516A" />
          {[0,1,2,3,4,5].map(i => <Path key={i} transform={'translate(' + (229 + i * 18) + ' ' + (218 + i * 8) + ')'}
            d="M-50 0H31 M45 0H144" stroke="#A4E3DF" strokeWidth={2} opacity={.34} />)}
          <Path d="M0 189Q101 218 191 238T497 300H0Z M760 180Q675 221 593 246L512 300H760Z" fill="#0F273A" />
          <Path d={positions.map(([x,y],i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ')} stroke="#B2D5ED"
            fill="none" strokeWidth={2.5} strokeDasharray="5 7" opacity={.62} />
        </>}
        {!night && <Path d="M0 256Q122 204 365 254T760 241V300H0Z" fill={oasis ? '#DDA166' : '#195D4A'} />}
        {positions.map(([x,y],i) => <G key={i} transform={'translate(' + x + ' ' + y + ')'}>
          {night ? <>
            {i < count && <Circle r={57} fill={'url(#' + id + 'halo)'} />}
            <Path d={star} fill={i < count ? '#FFF2A5' : '#2B4B68'}
              stroke={i < count ? '#FFDA72' : '#B5D9E3'} strokeWidth={3} />
          </> : <>
            <Ellipse rx={31} ry={5.5} fill={oasis ? '#A06138' : '#114D3B'} opacity={.45} />
            {oasis ? <Palm filled={i < count} /> : <Flower filled={i < count} index={i} />}
          </>}
          {i === count && <Path transform={'translate(0 ' + (night ? 47 : 19) + ')'} d="M-7 6L0 0L7 6"
            stroke={oasis ? '#613D28' : '#FFF5C6'} strokeWidth={4} strokeLinecap="round" fill="none" />}
        </G>)}
      </G>
    </Svg>
  </View>;
}

import React, { useId } from 'react';
import { View } from 'react-native';
import Svg, {
  Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop,
} from 'react-native-svg';
import { Label, useUI } from './ui';

type SceneProps = { count: number; target: number; compact?: boolean };

/** A night walk through the hills. Each lantern corresponds to one completed repetition. */
export function LanternScene({ count, target, compact, progress }: SceneProps & { progress: string }) {
  const { t } = useUI();
  return (
    <View accessible accessibilityRole="image" accessibilityLiveRegion="polite" testID="learn-lantern-scene"
      accessibilityLabel={progress + t(' · فوانيس مضيئة', ' · Lanterns lit')}
      style={{ width: '100%', backgroundColor: '#102D37', borderRadius: 17, overflow: 'hidden' }}>
      {/* Only one line overlaps the sky. Larger type expands the scene above the lanterns. */}
      <View style={{ alignSelf: 'center', maxWidth: '100%', zIndex: 1, paddingTop: compact ? 3 : 6, marginBottom: -25 }}>
        <Label testID="learn-link-progress" center size={14} weight="bold" ink="#FFF4C9"
          style={{ backgroundColor: '#102F36', paddingHorizontal: 8, borderRadius: 10, overflow: 'hidden' }}>{progress}</Label>
      </View>
      <LanternArt count={count} target={target} compact={compact} />
    </View>
  );
}

function LanternArt({ count, target, compact }: SceneProps) {
  const id = 'lanterns' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const { ar } = useUI();
  const paint = (name: string) => 'url(#' + id + name + ')';
  const complete = count >= target;
  return (
    <View aria-hidden style={{ width: '100%', aspectRatio: 760 / (compact ? 234 : 300) }}>
      <Svg viewBox={compact ? '0 23 760 234' : '0 0 760 300'} width="100%" height="100%">
        <Defs>
          <LinearGradient id={id + 'sky'} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0%" stopColor="#102D37" />
            <Stop offset="53%" stopColor="#26605B" />
            <Stop offset="100%" stopColor="#8BAA86" />
          </LinearGradient>
          <LinearGradient id={id + 'hill'} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0%" stopColor="#286354" />
            <Stop offset="100%" stopColor="#0C3D39" />
          </LinearGradient>
          <LinearGradient id={id + 'dome'} x1="0%" x2="100%" y1="10%" y2="70%">
            <Stop offset="0%" stopColor="#F3C877" />
            <Stop offset="100%" stopColor="#AC6239" />
          </LinearGradient>
          <LinearGradient id={id + 'walk'} x1="0%" x2="100%" y1="0%" y2="0%">
            <Stop offset="0%" stopColor="#C99D62" />
            <Stop offset="100%" stopColor="#F0D5A1" />
          </LinearGradient>
          <RadialGradient id={id + 'glow'} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#FFF48B" stopOpacity={0.85} />
            <Stop offset="42%" stopColor="#FFBB40" stopOpacity={0.34} />
            <Stop offset="100%" stopColor="#FFB72D" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={id + 'moonlight'} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor="#E8F5C4" stopOpacity={0.22} />
            <Stop offset="100%" stopColor="#C9FFE5" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <G transform={ar ? 'translate(0 0)' : 'translate(760 0) scale(-1 1)'}>
          <Rect width={760} height={300} fill={paint('sky')} />
          <Circle cx={628} cy={66} r={107} fill={paint('moonlight')} />
          <Path d="M637 33 A32 32 0 1 0 660 81 A30 30 0 0 1 637 33Z" fill="#FFE6A1" />
          {[
            [23,32,1.1],[98,24,1.8],[207,53,1.2],[247,17,1.4],[278,65,1.5],[297,38,.9],
            [333,16,1.5],[384,54,1.3],[420,80,1.6],[449,23,1.5],[505,40,1.4],[548,26,1],
            [568,74,1.4],[589,15,1.2],[685,23,1.6],[723,61,1.2],[742,14,1.3],[40,88,.8],
          ].map(([x, y, r], i) => <Circle key={i} cx={x} cy={y} r={r} fill="#E6EBCA" opacity={0.8} />)}
          {[[35,53],[167,34],[269,92],[352,43],[470,59],[531,89],[657,48],[709,98]].map(([x,y], i) => (
            <Path key={i} transform={'translate(' + x + ' ' + y + ')'}
              d="M0 -7L1.3 -1.3L6 0L1.3 1.3L0 7L-1.3 1.3L-6 0L-1.3 -1.3Z"
              fill="#FFE6A1" opacity={i % 3 ? 0.83 : 0.6} />
          ))}
          <Path d="M0 139Q60 88 144 122T295 118T445 134Q563 162 669 115Q728 99 760 105V300H0Z"
            fill="#75A287" opacity={0.42} />
          <Path d="M0 143L30 143V134H44V126H62V138H74V130H86V164H245V136H258V129H267V123H277V135H288V138
            H305V116H324V133H342V127H358V137H378V124H390V118H401V133H414V128H439V144H505V136H530V132
            H554V124H565V127H581V108H591V125H606V131H623V122H635V130H659V115H686V137H712V112H727V124H760V210H0Z"
            fill="#39796A" />
          <Path d="M0 154Q66 168 122 157T301 160Q386 179 473 155T633 151Q722 157 760 141V300H0Z"
            fill="#174E46" />
          <Path d="M0 179Q134 160 267 182T546 165Q684 149 760 180V300H0Z"
            fill={paint('hill')} />
          <Path d="M118 181C160 228 289 229 388 207C557 169 639 220 760 299L760 237
            C624 156 520 172 382 187C255 202 151 216 127 181Z" fill={paint('walk')} />
          <Path d="M122 180 C170 225 291 213 385 197 C555 165 653 205 760 268"
            stroke="#AD7650" opacity={0.38} strokeWidth={2.5} fill="none" strokeDasharray="6 9" strokeLinecap="round" />
          <Path d="M0 244 Q68 199 171 246 T409 265 Q529 225 655 300H0Z" fill="#103C39" />
          <Path d="M0 269Q100 242 193 288T360 287Q410 277 478 300H0Z" fill="#0B322E" />
          <Path d="M0 162Q50 140 94 174Q61 169 0 184Z M663 171Q722 136 760 145V185Z" fill="#0F3F37" />
          <Cypress x={29} y={178} size={1.1} />
          <Cypress x={42} y={182} size={0.64} />
          <Cypress x={209} y={179} size={0.76} />
          <Cypress x={222} y={177} size={0.51} />
          <Cypress x={729} y={176} size={0.93} />
          <Cypress x={746} y={180} size={1.2} />

          <G transform="translate(120 182)">
            {complete && <Circle r={126} cy={-49} fill={paint('glow')} opacity={0.65} />}
            <Ellipse cx={0} cy={2} rx={94} ry={6} fill="#082E2B" opacity={0.48} />
            <Tower x={-57} dome={paint('dome')} />
            <Tower x={56} dome={paint('dome')} />
            <Path d="M-65 0V-38H65V0Z" fill="#DEBE8C" />
            <Path d="M-73 -38H72" stroke="#F5D399" strokeWidth={6} strokeLinecap="round" />
            {[-48,-34,34,48].map(x => (
              <Path key={x} transform={'translate(' + x + ' 0)'}
                d="M-4 -9V-23Q-4 -28 0 -30Q4 -28 4 -23V-9Z" fill={complete ? '#FFF3B2' : '#326359'} />
            ))}
            <Path d="M-38 -51 Q-46 -75 -20 -86 Q-4 -95 0 -104 Q4 -95 20 -86 Q46 -75 38 -51Z"
              fill={paint('dome')} />
            <Path d="M0 -104 Q-28 -78 -20 -51 M0 -104Q24 -76 20 -51 M0 -104V-51"
              stroke="#FFE39C" opacity={0.7} strokeWidth={1.5} fill="none" />
            <Path d="M0 -105V-113" stroke="#E6BD6D" strokeWidth={2} />
            <Path d="M2 -125A6.7 6.7 0 1 0 6 -116A6.5 6.5 0 0 1 2 -125Z" fill="#F2D182" />
            <Rect x={-36} y={-51} width={72} height={13} fill="#EAD8B2" />
            <Rect x={-30} y={-48} width={60} height={48} fill="#F8E9C8" />
            <Path d="M-38 -52H38 M-34 -45H34" stroke="#A5693D" strokeWidth={3} strokeLinecap="round" />
            <Path d="M-18 0V-19Q-18 -31 0 -39Q18 -31 18 -19V0Z" fill="#C08750" />
            <Path d="M-13 0V-18Q-13 -28 0 -34Q13 -28 13 -18V0Z" fill={complete ? '#FFF2A3' : '#15493D'} />
            {complete && <Circle r={43} cy={-15} fill={paint('glow')} />}
            <Path d="M-54 0H54M-28 4H28M-32 8H32" stroke="#F1D89F" strokeWidth={3} strokeLinecap="round" />
          </G>

          {Array.from({ length: target }, (_, index) => {
            const fraction = target === 1 ? 0.5 : 1 - index / (target - 1);
            const x = 235 + 463 * fraction;
            const y = 210 - 24 * Math.sin(Math.PI * fraction) + 29 * Math.pow(fraction, 3);
            const scale = 0.77 + 0.26 * fraction;
            return (
              <G key={index} transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'}>
                <Lamp lit={index < count} glow={paint('glow')} />
              </G>
            );
          })}
        </G>
      </Svg>
    </View>
  );
}

function Lamp({ lit, glow }: { lit: boolean; glow: string }) {
  const frame = lit ? '#FFBF48' : '#AAC8C1';
  const inner = lit ? '#FFF6A7' : '#174942';
  return (
    <G transform="scale(1.14 1)">
      {lit && <Circle r={66} cy={-42} fill={glow} />}
      <Ellipse cx={0} cy={2} rx={28} ry={4.6} fill="#6B512E" opacity={0.25} />
      <Path d="M-15 -8L-19 -47L-12 -62H12L19 -47L15 -8Z" fill="#0E302D" stroke={frame} strokeWidth={3} />
      <Path d="M-13 -44L-6 -49V-16L-10 -14Z M-2 -50H2V-15H-2Z M6 -49L13 -44L10 -14L6 -16Z"
        fill={inner} />
      <Path d="M-17 -49L-14 -14H14L17 -49Q0 -58 -17 -49Z" fill={inner} stroke={frame} strokeWidth={2.4} />
      <Path d="M-10 -51L-7 -12M10 -51L7 -12M-8 -34L0 -45L8 -34L0 -23Z"
        stroke={frame} strokeWidth={2} fill="none" />
      <Circle cx={0} cy={-74} r={6} stroke={frame} strokeWidth={3} fill="none" />
      <Path d="M-18 -54L-12 -63L0 -70L12 -63L18 -54Z" fill={frame} />
      <Path d="M-20 -52H20M-17 -11H17M-20 -4H20" stroke={frame} strokeWidth={5} strokeLinecap="round" />
      {lit && <Circle r={22} cy={-33} fill={glow} />}
      {lit && <Path d="M0 -43L2 -35L7 -33L2 -31L0 -22L-2 -31L-7 -33L-2 -35Z" fill="#FFFCEA" />}
    </G>
  );
}

function Tower({ x, dome }: { x: number; dome: string }) {
  return (
    <G transform={'translate(' + x + ' 0)'}>
      <Path d="M-7 -32H7L5 -102H-5Z" fill="#E7D2A3" />
      <Path d="M-8 -85V-98Q-8 -104 0 -111Q8 -104 8 -98V-85Z" fill={dome} />
      <Path d="M-9 -84H9M-11 -67H11M-10 -62H10" stroke="#BC8A4C" strokeWidth={4} strokeLinecap="round" />
      <Path d="M0 -110V-118" stroke="#DBC680" strokeWidth={2} />
      <Path d="M-2 -70V-77Q0 -81 2 -77V-70Z" fill="#275547" />
    </G>
  );
}

function Cypress({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <G transform={'translate(' + x + ' ' + y + ') scale(' + size + ')'}>
      <Path d="M0 0V-26" stroke="#724F30" strokeWidth={3} />
      <Path d="M0 -63C-7 -51 -20 -7 0 -7C20 -7 7 -51 0 -63Z" fill="#0D3732" />
      <Path d="M0 -63C-7 -51 -20 -7 0 -7Z" fill="#286B55" />
    </G>
  );
}

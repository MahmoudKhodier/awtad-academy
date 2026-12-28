import React from 'react'
import { View } from 'react-native'
import Svg, { Circle, G, Path, Rect } from 'react-native-svg'
import type { Activity } from '../core/types'
import { activityColors } from './palette'

const gold = '#FFCF68', cream = '#FFFBED', shade = '#172945'

function Book({mint}: {mint:string}) {
  return <>
    <Path fill={shade} d="M24 68 Q56 70 92 87 Q126 70 160 68 V110 Q130 106 92 122 Q59 106 24 110Z"/>
    <Path fill={gold} d="M28 66 Q56 70 92 87 Q126 70 156 66 V106 Q130 103 92 118 Q59 103 28 106Z"/>
    <Path fill={cream} d="M33 60 Q60 56 89 74 V111 Q60 96 33 99Z"/>
    <Path fill={mint} d="M151 60 Q124 56 95 74 V111 Q124 96 151 99Z"/>
    <Path d="M44 72 Q61 72 78 82 M44 82 Q61 82 78 92 M140 72 Q123 72 106 82 M140 82 Q123 82 106 92" fill="none" stroke={shade} strokeWidth={2.8} strokeLinecap="round"/>
    <Path d="M58 98L69 101V119L63 113L58 116Z" fill={gold}/>
  </>
}

export function Illustration({activity, small, width = small ? 90 : 188}: {activity: Activity; small: boolean; width?:number}) {
  const {glow:mint, arch} = activityColors[activity]
  return <View aria-hidden importantForAccessibility="no-hide-descendants">
    <Svg width={width} height={width * 0.74} viewBox="0 0 184 136">
    <Path d="M17 120H167 M25 126H42 M142 126H159" stroke={mint} opacity={0.65} strokeWidth={2} strokeLinecap="round"/>
    <Path d="M35 114V64Q35 28 92 6Q149 28 149 64V114Z" fill={arch}/>
    <Path d="M40 112V66Q40 32 92 12Q144 32 144 66V112" stroke={mint} opacity={0.6} strokeWidth={2} fill="none"/>
    <Path d="M22 27L25 36L34 39L25 42L22 51L19 42L10 39L19 36Z M157 12L159 19L166 21L159 23L157 30L155 23L148 21L155 19Z" fill={gold}/>
    <Circle cx={167} cy={65} r={3} fill={mint}/>
    <Circle cx={26} cy={85} r={3} fill={cream}/>
    {(activity === 'online' || activity === 'onsite') && <>
      {activity === 'online' ? <Path d="M67 39 Q92 16 117 39 M77 48 Q92 34 107 48 M89 57 Q92 54 95 57" stroke={gold} strokeWidth={5} fill="none" strokeLinecap="round"/>
        : <Path d="M106 24 A20 20 0 1 0 112 51 A18 18 0 0 1 106 24Z" fill={gold}/>}
      <Book mint={mint}/>
    </>}
    {activity === 'course' && <>
      <Rect x={81} y={22} width={22} height={32} rx={11} fill={gold}/>
      <Path d="M74 42 A18 18 0 0 0 110 42 M92 60 V72 M85 33H93 M85 41H93" stroke={cream} strokeWidth={3.5} fill="none" strokeLinecap="round"/>
      <Book mint={mint}/>
    </>}
    {activity === 'football' && <G stroke={shade} strokeWidth={3} strokeLinejoin="round">
      <Path d="M53 58L26 57 M41 72H12 M44 87L32 88" fill="none" stroke={mint} strokeWidth={4} strokeLinecap="round"/>
      <Circle cx={92} cy={75} r={43} fill={cream}/>
      <Path d="M92 56L111 69L104 90H80L73 69Z M81 35L103 35L92 43Z M55 57L61 65L50 81Z M129 57L123 65L134 81Z M62 105L76 101L79 116Z M122 105L108 101L105 116Z" fill={shade}/>
      <Path d="M92 41V56 M59 64L73 69 M125 64L111 69 M80 90L74 105 M104 90L110 105" fill="none"/>
      <Path d="M108 42 Q127 52 126 75" fill="none" stroke={gold} strokeWidth={4} strokeLinecap="round"/>
    </G>}
    {activity === 'camp' && <>
      <Circle cx={124} cy={38} r={9} fill={gold}/>
      <Path d="M25 108L74 42H113L160 108Z" fill={mint}/>
      <Path d="M25 108L74 42L120 108Z" fill={gold}/>
      <Path d="M51 108L74 69L97 108Z" fill={shade}/>
      <Path d="M74 42V18" stroke={cream} strokeWidth={3}/>
      <Path d="M75 18L101 25L75 33Z" fill={gold}/>
      <Path d="M74 69L97 108L106 96Z" fill={cream}/>
      <Path d="M132 42L146 68H136L152 94H112L126 68H116Z" fill={cream}/>
      <Path d="M132 90V109" stroke={cream} strokeWidth={4}/>
    </>}
    {activity === 'nursery' && <>
      <Path d="M107 35L101 31 M118 31V23 M130 35L135 29" stroke={gold} strokeWidth={4} strokeLinecap="round"/>
      <Rect x={46} y={68} width={45} height={44} rx={5} fill={mint}/>
      <Path d="M44 63L69 34L94 63Z" fill={gold}/>
      <Path d="M58 112V94A10 10 0 0 1 78 94V112Z" fill={shade}/>
      <Rect x={96} y={84} width={43} height={28} rx={5} fill={gold}/>
      <Circle cx={117} cy={63} r={18} fill={cream}/>
      <Path d="M109 65Q117 74 125 65" fill="none" stroke={shade} strokeWidth={2.8} strokeLinecap="round"/>
      <Circle cx={111} cy={59} r={2} fill={shade}/><Circle cx={123} cy={59} r={2} fill={shade}/>
    </>}
    </Svg>
  </View>
}

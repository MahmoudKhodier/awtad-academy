import React from 'react'
import {View, Image} from 'react-native'
import Svg,{Circle,Defs,G,Line,LinearGradient,Path,Rect,Stop,ClipPath,Ellipse,Polygon,RadialGradient} from 'react-native-svg'
import {c, Row, Stack, Txt, useLayout} from './index'

export function Brand({dark=false,small=false,symbol=false}:{dark?:boolean;small?:boolean;symbol?:boolean}){
 const {t}=useLayout()
 return <Row gap={small?7:11}>
  <Image accessibilityLabel={symbol?t('أوتاد','Awtad'):undefined} accessible={symbol} source={require('../../assets/icon.png')} resizeMode="contain" style={{width:small?38:48,height:small?38:48,borderRadius:small?12:15}}/>
  {!symbol&&<Stack gap={0}>
    <Txt color={dark?c.onNav:c.brand} size={small?20:23} weight="bold" style={{lineHeight:small?31:34}}>{t('أوتاد','Awtad')}</Txt>
    {!small&&<Txt color={dark?'#BDD2F3':c.muted} size={12} weight="medium" style={{lineHeight:19}}>{t('أكاديمية أوتاد','Academy')}</Txt>}
  </Stack>}
 </Row>
}
const Star=({x,y,r=3}:{x:number;y:number;r?:number})=>
 <Path fill="#FFEBAD" d={'M'+x+' '+(y-r*1.6)+'q0 '+(r*1.5)+' '+(r*1.3)+' '+(r*1.6)+'q-'+(r*1.3)+' 0 -'+(r*1.3)+' '+(r*1.6)+'q0 -'+(r*1.5)+' -'+(r*1.3)+' -'+(r*1.6)+'q'+(r*1.3)+' 0 '+(r*1.3)+' -'+(r*1.6)}/>
function Dome({x,y,s=1,color='#3954A1',shade='#627BDC',lit=false}:{x:number;y:number;s?:number;color?:string;shade?:string;lit?:boolean}){
 return <G transform={'translate('+x+' '+y+') scale('+s+')'}>
  <Path fill={color} d="M-55 0 C-55 -33 -12 -41 0 -63 C12 -41 55 -33 55 0Z"/>
  <Path fill={shade} d="M0 -63 C-11 -39 -36 -30 -35 0 H-55 C-55 -33 -12 -41 0 -63"/>
  <Path stroke={color} strokeWidth="2" d="M0 -63 V-77"/>
  <Path fill="#F5CB78" d="M4 -84A5.7 5.7 0 1 0 7 -77A5 5 0 0 1 4 -84Z"/>
  <Rect x="-52" width="104" height="115" fill={color}/>
  <Rect x="-57" y="-2" height="5" width="114" rx="2" fill={shade}/>
  {[-38,-19,0,19,38].map((v,i)=><Path key={v} transform={'translate('+v+' 13)'} d="M-4 20V7Q-4 3 0 0Q4 3 4 7V20Z" fill={lit&&i%2===0?'#FFD888':shade}/>)}
 </G>
}
function Minaret({x,y,s=1,color='#275286',shade='#5193C3'}:{x:number;y:number;s?:number;color?:string;shade?:string}){
 return <G transform={'translate('+x+' '+y+') scale('+s+')'}>
  <Path fill={color} d="M-9 145 V27 L-12 19 H-7 V-1 L0 -22 L7 -1 V19 H12L9 27V145Z"/>
  <Path fill={shade} d="M-9 27H-4V145H-9Z M-7 0 L0 -22L-3 -1V18H-7Z"/>
  <Rect x="-13" y="17" width="26" height="4" rx="1" fill={shade}/>
  <Path fill="#FFD68B" d="M-2 15V8L0 5L2 8V15Z"/>
  <Path stroke={color} strokeWidth="1.7" d="M0 -26V-20"/>
 </G>
}
function Frond({x,y,s=1,flip=false,color='#103F36'}:{x:number;y:number;s?:number;flip?:boolean;color?:string}){
 return <G transform={'translate('+x+' '+y+') scale('+(flip?-s:s)+' '+s+')'} fill={color}>
   <Path d="M0 90 Q10 20 84 -8 Q15 24 5 93Z"/>
   {[0,1,2,3,4].map((v)=><G key={v} transform={'translate('+(v*v*2+5)+' '+(70-v*14)+') rotate('+(v*7-22)+')'}>
    <Path d="M0 0 Q-18 -24 -6 -44 Q9 -24 0 0"/>
    <Path d="M1 3 Q22 -16 42 -8 Q33 7 1 3"/>
   </G>)}
   <Path d="M54 6 Q63 -17 99 -14 Q84 4 54 6"/>
 </G>
}
export function Skyline({width=390,height=270,id='sky',portrait=false}:{width?:number|string;height?:number|string;id?:string;portrait?:boolean}){
 const path=portrait?'M30 382 V165 Q30 89 127 52 Q163 38 186 14 Q209 38 245 52 Q342 89 342 165V382Z':'M30 300 V165 Q30 89 127 52 Q163 38 186 14 Q209 38 245 52 Q342 89 342 165V300Z'
 return <Svg width={width} height={height} viewBox={portrait?'0 0 372 382':'0 0 400 300'} preserveAspectRatio="xMidYMax meet" accessible={false}>
  <Defs>
   <LinearGradient id={id+'air'} x1="0" x2="0" y1="0" y2="1"><Stop offset="0" stopColor="#9188DB"/><Stop offset="0.3" stopColor="#F28B9B"/><Stop offset="0.63" stopColor="#FFB36F"/><Stop offset="1" stopColor="#FFE09A"/></LinearGradient>
   <RadialGradient id={id+'sun'}><Stop offset="0" stopColor="#FFF4C5" stopOpacity="1"/><Stop offset="1" stopColor="#FFE7AD" stopOpacity="0"/></RadialGradient>
   <ClipPath id={id+'frame'}><Path d={path}/></ClipPath>
  </Defs>
  <Path d={path} fill="none" stroke="#FFDA90" strokeWidth="1.6" opacity=".83" transform="translate(-9 -7) scale(1.05 1.027)"/>
  <G clipPath={'url(#'+id+'frame)'}>
   <Rect width={400} height={portrait?382:300} fill={'url(#'+id+'air)'}/>
   <G transform={portrait?'translate(0 43)':undefined}>
   <Circle cx="234" cy="129" r="96" fill={'url(#'+id+'sun)'}/>
   <Circle cx="234" cy="129" r="36" fill="#FFF4C6"/>
   <Star x={132} y={48} r={4}/><Star x={222} y={53} r={3}/><Star x={156} y={86} r={2.7}/>
   <Path fill="#FFF3BD" opacity=".53" d="M44 58 Q161 41 214 61Q112 52 44 58"/>
   <Path fill="#FFF3BD" opacity=".55" d="M19 137 Q92 126 187 136Q124 141 19 137 M141 103 Q232 97 305 102 Q231 105 141 103"/>
   <Path d="M259 82q6 -2 10 3q4 -6 9 -6m-39 -9q5 -2 8 2q2 -4 7 -5m21 31q4 -2 7 2q3 -5 7 -5M112 100q5 -3 9 1q3 -5 7 -5" stroke="#674D82" fill="none" strokeLinecap="round" strokeWidth="1.6"/>
   </G>
   <G transform={portrait?'translate(0 82)':undefined}>
   <Path d="M0 170Q70 140 164 176T400 151V300H0Z" fill="#E49591"/>
   <Dome x={299} y={171} s={.5} color="#A27596" shade="#D594AF"/><Minaret x={273} y={128} s={.45} color="#A27596" shade="#D594AF"/>
   <Path d="M0 170L131 192L309 177L400 154V300H0Z" fill="#80689E"/>
   <Minaret x={65} y={113} s={.79}/><Minaret x={215} y={125} s={.71}/>
   <Dome x={148} y={172} s={1.12} lit/><Dome x={78} y={191} s={.57} color="#2A6895" shade="#4999B9"/><Dome x={216} y={194} s={.6} color="#2A6895" shade="#4999B9"/>
   <Path d="M0 229 Q94 194 174 223Q250 240 400 182V300H0Z" fill="#23487B"/>
   <Path d="M0 252Q102 267 243 235T400 236V301H0Z" fill="#142E5A"/>
   <Path d="M32 255Q123 230 252 267T350 280V308H0Z" fill="#21406A"/>
   <Frond x={295} y={161} flip s={.72} color="#1B5E69"/>
   <Frond x={332} y={188} flip s={.76} color="#12385B"/>
   </G>
  </G>
  <G transform={portrait?'translate(0 82)':undefined}>
  <Frond x={18} y={190} s={1.1} color="#142A51"/><Frond x={-1} y={221} s={.93} color="#268987"/>
  <Frond x={343} y={215} s={.94} flip color="#142A51"/>
  <G transform="translate(183 245)">
    <Ellipse cy={41} rx={98} ry={8} fill="#0B1836" opacity=".42"/>
    <Path d="M-72 -10 L43 41H65L-64 -17Z" fill="#B6783E"/><Path d="M72 -10L-43 41H-65L64 -17Z" fill="#DDA85F"/>
    <Path d="M-88 -35 L-69 -5L-4 14Q0 21 5 14L69 -5L88 -35Z" fill="#9F7237"/>
    <Path d="M0 -12Q-19 -32 -82 -41L-69 -10Q-18 -1 0 12Q19 -1 69 -10L82 -41Q28 -37 0 -12Z" fill="#E6BF7B"/>
    <Path d="M0 -12Q-19 -32 -82 -41L-69 -15Q-18 -6 0 7Q19 -6 69 -15L82 -41Q28 -37 0 -12Z" fill="#FFF5D4"/>
    <Path d="M0 -14Q-17 -38 -71 -49L-62 -22Q-19 -14 0 7Q17 -14 62 -22L71 -49Q17 -38 0 -14Z" fill="#FFF9E8"/>
    <Path d="M0 -14Q-17 -38 -71 -49L-62 -22Q-19 -14 0 7Z" fill="#F4E7C1"/>
    <Path d="M0 6V-13M-57 -40Q-22 -29 -11 -17M-53 -34Q-28 -28 -12 -13M-50 -29Q-26 -21 -13 -9M57 -40Q22 -29 11 -17M53 -34Q28 -28 12 -13M50 -29Q26 -21 13 -9" fill="none" stroke="#CAA268" strokeWidth="1.3" strokeLinecap="round"/>
    <Path d="M14 -2 l-1 21 l5 -3 l5 3l-2 -24Z" fill="#8B4939"/>
  </G>
  </G>
  <Star x={68} y={62} r={3.7}/><Star x={317} y={62} r={2.7}/><Star x={374} y={153} r={3.2}/><Star x={18} y={124} r={2.1}/><Star x={289} y={25} r={2.4}/>
 </Svg>
}
export function Lantern({size=75}:{size?:number}){
 return <Svg width={size} height={size} viewBox="0 0 86 86" accessible={false}>
 <Circle cx="43" cy="43" r="40" fill="#FBF0CF"/>
 <Circle cx="43" cy="43" r="31" fill="#FFE4A2"/>
 <Path d="M43 5V14M40 18A3 3 0 1 0 46 18A3 3 0 1 0 40 18" stroke="#936223" strokeWidth="2" fill="none"/>
 <Path fill="#187459" d="M26 35L29 29L35 27L43 19L51 27L57 29L60 35Z M26 34L30 61H56L60 34Z M30 59H56L61 65L57 68H29L25 65Z"/>
 <Path fill="#FFF4C1" d="M30 37L33 57H37L36 37Z M40 37L40 57H46L46 37Z M50 37L49 57H53L56 37Z"/>
 <Path stroke="#C6893F" d="M24 34H62M27 61H59M31 69H55" strokeWidth="3" strokeLinecap="round"/>
 <Star x={17} y={27} r={3}/><Star x={68} y={45} r={3}/>
 </Svg>
}
// A low-contrast eightfold tile drawn behind the arch, clipped by the lesson card.
function Tilework({x,y}:{x:number;y:number}){
 return <G transform={'translate('+x+' '+y+')'} fill="none" stroke="#CEDEFF" strokeWidth="1">
   <Path d="M0 -41 L12 -29 H29 V-12 L41 0 L29 12 V29 H12 L0 41 L-12 29 H-29 V12 L-41 0 L-29 -12 V-29 H-12 Z"/>
   <Path d="M-41 0 L-12 -12 L0 -41 L12 -12 L41 0 L12 12 L0 41 L-12 12Z M-29 -29 L0 -17 L29 -29 L17 0 L29 29 L0 17 L-29 29 L-17 0Z"/>
 </G>
}
export function LessonArt({welcome=false}:{welcome?:boolean}={}){
 const {ar,width,wide,fontScale}=useLayout()
 const small=width<355,portrait=!wide&&width<500
 const size=wide?'48%':width>=500?'46%':fontScale>1.12?'40%':welcome?(ar?'48%':'43%'):small?'44%':'46%'
 return <View pointerEvents="none" style={{position:'absolute',top:0,left:0,right:0,bottom:0}} accessible={false}>
  <View style={{flex:1,transform:[{scaleX:ar?1:-1}]}}>
   <Svg width="100%" height="100%" viewBox={wide?'0 0 980 268':'0 0 390 220'} preserveAspectRatio="none" accessible={false}>
    <Defs><LinearGradient id="twilight" x1="0" x2="1" y1="1" y2="0">
     <Stop offset="0" stopColor="#6B65C8"/><Stop offset="0.58" stopColor="#24478B"/><Stop offset="1" stopColor="#152C58"/>
    </LinearGradient></Defs>
    <Rect width={wide?980:390} height={wide?268:220} fill="url(#twilight)"/>
    <G opacity=".14">
     {Array.from({length:wide?8:3},(_,i)=><G key={i} opacity={1-i/(wide?8:3)}>
      {[0,1,2,3,4].map(j=><Tilework key={j} x={i*82+5} y={j*82-23}/>)}
     </G>)}
    </G>
    <Path d={wide?'M0 188Q204 128 383 213Q480 264 662 224Q820 190 980 239V268H0Z':'M0 135Q117 156 183 194Q262 235 390 170V220H0Z'} fill="#171D52" opacity=".26"/>
    <Path d={wide?'M0 230Q189 256 318 222T603 232Q884 284 980 242V268H0Z':'M0 204Q78 177 171 204T390 200V220H0Z'} fill="#121F46" opacity=".31"/>
    <G opacity=".92">
     {wide?<><Star x={61} y={103} r={3}/><Star x={412} y={55} r={4}/><Star x={502} y={145} r={3}/><Star x={467} y={81} r={2}/><Star x={548} y={74} r={2}/></>:<><Star x={25} y={59} r={2.7}/><Star x={97} y={27} r={2.2}/><Star x={143} y={46} r={3}/></>}
    </G>
   </Svg>
  </View>
  <View style={{position:'absolute',bottom:0,[ar?'left':'right']:wide?'2%':portrait?1:5,width:size,height:wide?'97%':'94%',maxWidth:470}}>
   <Skyline width="100%" height="100%" portrait={portrait} id={welcome?'welcome':'next'}/>
  </View>
 </View>
}

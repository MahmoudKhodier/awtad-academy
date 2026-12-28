import React from 'react'
import {Image,View} from 'react-native'
import Svg,{Circle,Ellipse,G,Path,Rect} from 'react-native-svg'
import type {Student} from '../core/types'
import {Txt,c,useLang} from '../ui'
import {display} from './model'

export function Avatar({student,demo,size=46}:{student:Student;demo:boolean;size?:number}){
 const lang=useLang()
 const style={width:size,height:size,borderRadius:size/2}
 if(student.avatar&&/^data:image\/(?:jpeg|png|webp);base64,/.test(student.avatar))return <Image resizeMode="cover" source={{uri:student.avatar}} style={style}/>
 if(!demo||!['s1','s2'].includes(student.id))return <View style={[style,{alignItems:'center',justifyContent:'center',backgroundColor:c.mint}]}>
  <Txt size={size*.44} weight="bold" color={c.primary} align="center">{display(student,lang).slice(0,1)}</Txt></View>
 const leila=student.id==='s2'
 return <View style={[style,{overflow:'hidden',backgroundColor:leila?'#F5E0D0':'#F8DB9F'}]} aria-hidden>
 <Svg width={size} height={size} viewBox="0 0 80 80" accessible={false}>
  {leila?<Path fill="#B77067" d="M9 68Q14 62 14 43C13 3 58 -4 65 27L71 68L76 83H1Z"/>:null}
  <Path d="M8 83Q10 63 32 59H48Q70 62 72 83Z" fill={leila?'#B85B57':'#18644F'}/>
  <Path d="M32 52V63Q40 70 48 63V52Z" fill="#CA835B"/>
  <Ellipse cx={20} cy={39} rx={5} ry={7} fill="#D78F63"/>
  <Ellipse cx={60} cy={39} rx={5} ry={7} fill="#D78F63"/>
  <Path d="M19 35C18 6 62 6 61 35L59 45Q58 58 40 61Q23 58 21 45Z" fill="#EFB188"/>
  {leila?<G>
   <Path fill="#C8756E" d="M11 80Q17 61 15 35Q16 9 40 8Q65 10 66 33L70 77Q56 73 41 74Q21 72 11 80M21 38C22 68 59 68 60 38Q45 37 36 23Q33 34 21 38" fillRule="evenodd"/>
   <Path d="M16 60Q28 69 61 66L51 75Q25 75 15 67" fill="#ECA699"/>
  </G>:<G>
   <Path d="M20 39Q11 31 16 20Q11 12 24 13Q27 4 37 8Q43 1 52 9Q67 9 62 20Q70 26 59 38L56 26Q44 32 30 23Q25 28 22 28Z" fill="#49342B"/>
   <Path d="M25 16Q26 9 36 13M42 13Q49 9 53 15" stroke="#765244" fill="none" strokeWidth={2.6} strokeLinecap="round"/>
   <Path d="M28 60Q38 75 52 60L54 65Q39 82 26 65" fill="#F9F4DD"/>
  </G>}
  <G fill="#492F26">
   <Ellipse cx={31.5} cy={40.5} rx={2.1} ry={2.7}/><Ellipse cx={48.5} cy={40.5} rx={2.1} ry={2.7}/>
  </G>
  <Path d="M28 35Q31 33 34 35M46 35Q49 33 52 35M34 50Q40 55 46 50" stroke="#714239" strokeWidth="1.8" strokeLinecap="round" fill="none"/>
  <Ellipse cx={26} cy={46} rx={3} ry={1.8} fill="#E39176"/><Ellipse cx={54} cy={46} rx={3} ry={1.8} fill="#E39176"/>
 </Svg></View>
}

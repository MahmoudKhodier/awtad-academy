import React from 'react'
import {View} from 'react-native'
import {ChartNoAxesCombined,ReceiptText} from 'lucide-react-native'
import {Row,Stack,Touch,Txt,c,useLayout} from '../ui'
import {accents,toneFor} from '../ui/palette'
import {today} from '../core/time'
import {tuitionBadge} from './tuitionBadge'
import type {FamilyProps} from './model'

export function FamilyShortcuts({p,grade,hasReport}:{p:FamilyProps;grade?:number;hasReport:boolean}){
 const {t,go,data,student,actor}=p
 const {width,fontScale,dir}=useLayout()
 if(actor.role!=='parent'||!actor.studentIds.includes(student.id))return null
 const narrow=width<355
 const large=fontScale>1.2 || width<310
 const actions=[
  ['payments',ReceiptText,t('المدفوعات','Payments'),tuitionBadge(data,student.id,today(),t)],
  ['reports',ChartNoAxesCombined,t('التقارير','Reports'),grade!==undefined?t('آخر تقييم ','Latest ')+'\u2066'+grade+'%\u2069':
   hasReport?t('التقرير الأخير','View latest'):t('لا تقارير بعد','No reports yet')],
 ] as const
 return <Row wrap gap={narrow?7:10} testID="family-shortcuts" style={{alignItems:'stretch'}}>
  {actions.map(([route,Mark,title,detail])=>{
   const tone=accents[toneFor(route)]
   return <Touch key={route} testID={'shortcut-'+route} accessibilityLabel={title+' · '+detail}
    onPress={()=>go(route)} hoverStyle={{borderColor:tone.solid}}
    style={{backgroundColor:c.white,borderWidth:1,borderColor:c.line,borderRadius:16,
     minHeight:narrow?52:56,flexBasis:large?'100%':0,flexGrow:1,flexDirection:dir,alignItems:'center',
     gap:narrow?6:9,paddingHorizontal:narrow?7:10,paddingVertical:narrow?5:7}}>
    <View style={{height:narrow?32:38,width:narrow?32:38,alignItems:'center',justifyContent:'center',backgroundColor:tone.soft,borderRadius:11}}>
     <Mark color={tone.solid} size={narrow?19:22} strokeWidth={2.1}/>
    </View>
    <Stack gap={0} style={{flex:1}}>
     <Txt weight="bold" size={narrow?14:15} color={tone.ink}>{title}</Txt>
     <Txt weight="medium" size={narrow?12:13} color={c.muted}>{detail}</Txt>
    </Stack>
   </Touch>
  })}
 </Row>
}

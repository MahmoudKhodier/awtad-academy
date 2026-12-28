import React, { type ReactNode } from 'react'
import { View } from 'react-native'
import Svg, { G, Path } from 'react-native-svg'
import { CalendarDays, type LucideIcon } from 'lucide-react-native'
import { Row, Stack, Txt, c, useLayout } from './index'

/** Identify the current workspace even when the phone hides the account rail. */
export function Workday({date,title,info,children,roleLabel,icon:Icon=CalendarDays,role='teacher'}:{
  date:string;title:string;info?:string;children?:ReactNode;roleLabel?:string;icon?:LucideIcon
  role?:'teacher'|'coordinator'|'manager'
}) {
  const {ar,compact} = useLayout()
  const surface = {teacher:'#153E7F',coordinator:'#124D66',manager:'#2C3266'}[role]
  return <Stack gap={5} style={{overflow:'hidden',backgroundColor:surface,paddingHorizontal:compact?16:22,paddingVertical:14}}>
    <View pointerEvents="none" aria-hidden={true} style={{position:'absolute',top:0,bottom:0,[ar?'left':'right']:0,width:175}}>
      <Svg width="100%" height="100%" viewBox="0 0 175 100" preserveAspectRatio="xMidYMid slice">
        <G stroke="#C5E4FF" strokeWidth="1" fill="none" opacity=".14">
          {[0,1,2].map(x => [0,1,2].map(y =>
            <Path key={x+'-'+y} transform={'translate('+(x*62+25)+' '+(y*62-12)+')'}
              d="M0 -31L9 -22H22V-9L31 0L22 9V22H9L0 31L-9 22H-22V9L-31 0L-22 -9V-22H-9ZM-22 -22L0 -13L22 -22L13 0L22 22L0 13L-22 22L-13 0ZM-31 0L-9 9L0 31L9 9L31 0L9 -9L0 -31L-9 -9Z"/>))}
        </G>
      </Svg>
    </View>
    <Row wrap gap={6} style={{justifyContent:'space-between'}}>
      <Row gap={7} style={{maxWidth:'100%'}}>
        <Icon size={18} strokeWidth={2} color={c.gold}/>
        <Txt size={14} color={roleLabel?c.gold:c.white} weight="bold">{roleLabel||date}</Txt>
      </Row>
      {!!roleLabel && <Txt size={14} color="#E0EEFF" weight="medium">{date}</Txt>}
    </Row>
    <Row wrap gap={6}>
      <Txt heading weight="bold" color={c.white} size={23} style={{flexBasis:155,flexGrow:1}}>{title}</Txt>
      {children}
    </Row>
    {!!info && <Txt size={15} color="#E0EEFF">{info}</Txt>}
  </Stack>
}

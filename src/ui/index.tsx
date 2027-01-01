import React, {createContext,forwardRef,useContext,useId,useState,type PropsWithChildren,type ReactNode} from 'react'
import {Platform,Pressable,Text,TextInput,View,useWindowDimensions,type TextInputProps,type StyleProp,type TextStyle,type ViewStyle,type TextProps, type PressableProps} from 'react-native'
import {Check, ChevronLeft, ChevronRight, AlertCircle, CheckCircle2, Info, Inbox, type LucideIcon} from 'lucide-react-native'
import type {Lang} from '../core/types'
import {textIsRtl} from './text'

import {accents,c,pick,type Accent,type Scheme} from './palette'
export {accents,c,toneFor,type Accent} from './palette'

export const ActivityAccent=createContext<Accent>('lessons')
export function useAccent(override?:Accent) {
 const current=useContext(ActivityAccent)
 return accents[override??current]
}
const cardShadow=Platform.OS==='web'
 ? {boxShadow:'0 2px 3px rgba(25,39,67,0.035), 0 5px 18px rgba(25,39,67,0.035)'}
 : {shadowColor:'#172440',shadowOffset:{width:0,height:2},shadowRadius:5,shadowOpacity:.05,elevation:1}
export const Language=createContext<Lang>('ar')
export const Appearance=createContext<Scheme>('light')
export const useScheme=()=>useContext(Appearance)
export function useLang(){return useContext(Language)}
export function useLayout(){
  const lang=useLang(),{width,height,fontScale}=useWindowDimensions(),ar=lang==='ar'
  return {lang,width,height,fontScale,ar,desktop:width>=1024,wide:width>=700,compact:width<480,dir:ar?'row-reverse' as const:'row' as const, align:ar?'right' as const:'left' as const,t:(a:string,b:string)=>ar?a:b}
}
type VStyle=StyleProp<ViewStyle>
type TxtProps=Omit<TextProps,'style'> & {weight?:'regular'|'medium'|'bold';size?:number;color?:string;align?:'left'|'right'|'center';lines?:number;heading?:boolean;natural?:boolean;style?:StyleProp<TextStyle>}
export function Txt({weight='regular',size=16,color=c.ink,align,lines,heading,natural,style,children,...props}:TxtProps){
 const rtl=useLang()==='ar'
 const ar=natural&&typeof children==='string'?textIsRtl(children,rtl):rtl
 return <Text accessibilityRole={heading?'header':undefined} numberOfLines={lines} {...props}
 style={[{fontFamily:weight==='bold'?'AwtadBold':weight==='medium'?'AwtadMedium':'Awtad',fontSize:size,lineHeight:Math.ceil(size*(ar?1.63:1.48)),textAlign:align??(ar?'right':'left'),writingDirection:ar?'rtl':'ltr',color,flexShrink:1,minWidth:0,includeFontPadding:false},Platform.OS==='web'?{overflowWrap:'anywhere'} as TextStyle:null,style]}>{children}</Text>
}
type LayoutProps = PropsWithChildren<{gap?:number;style?:VStyle;testID?:string}>
export function Stack({children,gap=16,style,testID}:LayoutProps){return <View testID={testID} style={[{gap,minWidth:0},style]}>{children}</View>}
export function Row({children,gap=10,wrap=false,style,testID}:LayoutProps&{wrap?:boolean}){
 const ar=useLang()==='ar'
 return <View testID={testID} style={[{flexDirection:ar?'row-reverse':'row',alignItems:'center',gap,flexWrap:wrap?'wrap':'nowrap',minWidth:0},style]}>{children}</View>
}
export function Card({children,gap=16,style,testID}:LayoutProps){
 const {compact}=useLayout()
 return <Stack testID={testID} gap={gap} style={[{padding:compact?16:22,borderRadius:20,backgroundColor:c.white,borderWidth:1,borderColor:c.line},cardShadow,style]}>{children}</Stack>
}
export function Split({children,gap=20,ratio=1,at=760,style}:LayoutProps&{ratio?:number;at?:number}){
 const {dir,width}=useLayout()
 const side=width>=at
 return <View style={[{flexDirection:side?dir:'column',gap,alignItems:'stretch',minWidth:0},style]}>
 {React.Children.toArray(children).map((child,i)=><View key={i} style={side?{flex:i===0?ratio:1,minWidth:0}:{minWidth:0}}>{child}</View>)}</View>
}
type TouchProps=Omit<PressableProps,'children'|'style'> & {children?:ReactNode;style?:VStyle;hoverStyle?:VStyle;focusStyle?:VStyle}
export function Touch({children,style,hoverStyle,focusStyle,disabled,...props}:TouchProps){
 const [focus,setFocus]=useState(false),[hover,setHover]=useState(false)
 // React Native Web 0.21 ignores accessibilityState on checkboxes and
 // radios, and handles Space only for buttons. Share the ordinary click path.
 const checkable=Platform.OS==='web'&&(props.accessibilityRole==='checkbox'||props.accessibilityRole==='radio')
 const webCheck=checkable?{
   'aria-checked':props.accessibilityState?.checked,
   onKeyDown(event:React.KeyboardEvent<HTMLElement>){
     if(event.key!==' '||event.target!==event.currentTarget||event.defaultPrevented||
        event.altKey||event.ctrlKey||event.metaKey)return
     event.preventDefault()
     if(!disabled&&!event.repeat)event.currentTarget.click()
   },
 }:{}
 return <Pressable accessibilityRole="button" disabled={disabled} {...webCheck} {...props}
 onFocus={e=>{setFocus(true);props.onFocus?.(e)}} onBlur={e=>{setFocus(false);props.onBlur?.(e)}}
 onHoverIn={e=>{setHover(true);props.onHoverIn?.(e)}} onHoverOut={e=>{setHover(false);props.onHoverOut?.(e)}}
 style={({pressed})=>[{minWidth:0},style,!disabled&&hover&&hoverStyle,pressed&&!disabled&&{opacity:.78},disabled&&{opacity:.52},focus&&Platform.OS==='web'&&({outlineStyle:'solid',outlineWidth:3,outlineOffset:3,outlineColor:pick('#BB6200','#FFB45C')} as ViewStyle),focus&&focusStyle]}>
 {children}</Pressable>
}
type Btn = {accent?:Accent;label:string;onPress:()=>void;variant?:'primary'|'outline'|'soft'|'text'|'danger';icon?:LucideIcon;disabled?:boolean;compact?:boolean;style?:VStyle;testID?:string;accessibilityLabel?:string;trailing?:LucideIcon}
export function Button({label,onPress,accent,variant='primary',icon:Icon,disabled=false,compact=false,style,testID,accessibilityLabel,trailing:Trailing}:Btn){
 const ar=useLang()==='ar'
 const tone=useAccent(accent)
 const primary=variant==='primary',danger=variant==='danger',outline=variant==='outline',link=variant==='text'
 const color=primary||danger?c.onSolid:variant==='soft'?tone.ink:tone.solid
 const bg=primary?tone.solid:danger?c.danger:link?'transparent':outline?c.white:tone.soft
 return <Touch testID={testID} accessibilityLabel={accessibilityLabel??label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
 style={[{flexDirection:ar?'row-reverse':'row',gap:compact?6:9,justifyContent:'center',alignItems:'center',flexShrink:1,maxWidth:'100%',paddingVertical:compact?7:11,paddingHorizontal:link?6:compact?11:18,minWidth:44,minHeight:compact?44:50,borderRadius:compact?12:14,backgroundColor:bg,borderWidth:1,borderColor:outline?tone.solid+'77':'transparent'},style]}
 hoverStyle={{backgroundColor:primary?tone.ink:danger?pick('#80282B','#FFC2C7'):outline||link?tone.soft:tone.solid+'27'}}>
 {Icon&&<Icon size={compact?17:20} color={color} strokeWidth={2}/>}
 <Txt color={color} size={compact?14:16} weight="bold" align="center">{label}</Txt>
 {Trailing&&<Trailing size={compact?16:19} color={color}/>}
 </Touch>
}
export function Choice({label,selected,onPress,disabled,style,accent,outlined=false}:{outlined?:boolean;accent?:Accent;label:string;selected:boolean;onPress:()=>void;disabled?:boolean;style?:VStyle}){
 const {dir}=useLayout(),tone=useAccent(accent)
 const mark=outlined?tone.ink:c.onSolid
 return <Touch accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected,disabled}} {...(Platform.OS==='web'?{'aria-pressed':selected}:{})} onPress={onPress} disabled={disabled} style={[{flexDirection:dir,gap:6,alignItems:'center',justifyContent:'center',paddingVertical:8,paddingHorizontal:13,borderRadius:13,minHeight:44,borderWidth:outlined&&selected?2:1,maxWidth:'100%',backgroundColor:selected?(outlined?tone.soft:tone.solid):c.white,borderColor:selected?tone.solid:pick('#B6C1D0','#4A5A6E')},style]} hoverStyle={{borderColor:tone.solid}}>
 {selected&&<Check size={16} color={mark} strokeWidth={2.5}/>}<Txt weight={selected?'bold':'medium'} size={15} color={selected?mark:c.ink} align="center">{label}</Txt>
 </Touch>
}
export function Tag({label,tone='green'}:{label:string;tone?:'green'|'amber'|'gray'|'red'}){
 const [bg,color]=tone==='green'?[c.successBg,c.success]:tone==='amber'?[c.cream,c.amber]:tone==='red'?[c.red,c.danger]:[c.pale,c.muted]
 return <View style={{flexShrink:1,maxWidth:'100%',paddingVertical:4,paddingHorizontal:10,backgroundColor:bg,borderRadius:10}}><Txt size={13} weight="medium" color={color}>{label}</Txt></View>
}
export const Field=forwardRef<TextInput,TextInputProps&{label:string;error?:string;hint?:string}>(function Field({label,error,hint,style,multiline,onFocus,onBlur,...props},ref){
 const {ar}=useLayout(),tone=useAccent(), [focused,setFocused]=useState(false),id=useId()
 const message=error||hint
 const instructions=Platform.OS==='web'
  ? {'aria-describedby':message?id+'-message':undefined,'aria-invalid':error?true:undefined}
  : {accessibilityHint:message}
 const latin=props.keyboardType==='email-address'||props.keyboardType==='url'||props.keyboardType==='phone-pad'||props.keyboardType==='numeric'
 return <Stack gap={6}>
 <Txt nativeID={id} size={15} weight="medium" color={c.forest}>{label}</Txt>
 <TextInput ref={ref} accessibilityLabel={label} placeholderTextColor={pick('#5E6B80','#9AA9BC')} selectTextOnFocus={false} multiline={multiline} textAlignVertical={multiline?'top':'center'} selectionColor={tone.solid+'55'} {...instructions} {...props}
 onFocus={e=>{setFocused(true);onFocus?.(e)}} onBlur={e=>{setFocused(false);onBlur?.(e)}}
 style={[{fontFamily:'Awtad',fontSize:16,color:c.ink,textAlign:ar&&!latin?'right':'left',writingDirection:ar&&!latin?'rtl':'ltr',minWidth:0,minHeight:multiline?104:50,paddingVertical:11,paddingHorizontal:13,borderWidth:1.3,borderRadius:12,borderColor:error?c.danger:focused?tone.solid:pick('#9FAEC2','#5A6B80'),backgroundColor:props.editable===false?c.pale:c.white},Platform.OS==='web'?({outlineWidth:0,lineHeight:26} as TextStyle):null,style]}/>
 {message?<Txt nativeID={id+'-message'} accessibilityRole={error?'alert':undefined} size={error?14:13} color={error?c.danger:c.muted}>{message}</Txt>:null}
 </Stack>
})
export function Section({title,subtitle,action}:{title:string;subtitle?:string;action?:ReactNode}){
 return <Row wrap style={{justifyContent:'space-between'}}><Stack gap={2} style={{flexGrow:1,flexShrink:1}}><Txt size={20} weight="bold" heading>{title}</Txt>{!!subtitle&&<Txt size={14} color={c.muted}>{subtitle}</Txt>}</Stack>{action}</Row>
}
export function Empty({title,detail,action}:{title:string;detail?:string;action?:ReactNode}){
 return <Stack gap={8} style={{alignItems:'center',justifyContent:'center',padding:22}}>
 <Inbox size={34} color={c.muted}/><Txt size={18} weight="bold" align="center">{title}</Txt>{detail?<Txt size={15} color={c.muted} align="center">{detail}</Txt>:null}{action}</Stack>
}
export function NoticeBox({text,tone='info'}:{text:string;tone?:'info'|'error'|'success'}){
 const [bg,color,Icon]=tone==='error'?[c.red,c.danger,AlertCircle] as const:tone==='success'?[c.successBg,c.success,CheckCircle2] as const:[pick('#E8F1FF','#182F4C'),c.blue,Info] as const
 return <Row style={{padding:14,borderRadius:14,alignItems:'flex-start',backgroundColor:bg}}><Icon size={19} color={color} style={{marginTop:2}}/><Txt accessibilityRole={tone==='error'?'alert':undefined} color={color} size={15}>{text}</Txt></Row>
}
export function Line(){return <View style={{height:1,backgroundColor:c.line}}/>}
export function Tile({title,detail,icon:Icon,onPress,badge,tint,color,accent,style,accessibilityLabel,testID}:{testID?:string;accent?:Accent;title:string;detail?:string;accessibilityLabel?:string;icon:LucideIcon;onPress:()=>void;badge?:string;tint?:string;color?:string;style?:VStyle}){
 const {ar,dir}=useLayout(),tone=useAccent(accent),Arrow=ar?ChevronLeft:ChevronRight
 return <Touch testID={testID} accessibilityLabel={accessibilityLabel??(detail||badge?undefined:title)} onPress={onPress} style={[{flexDirection:dir,alignItems:'center',gap:12,minHeight:64,paddingVertical:10,borderRadius:12},style]} hoverStyle={{backgroundColor:c.pale}}>
 <View style={{backgroundColor:tint??(accent?tone.solid:tone.soft),borderRadius:14,width:44,height:44,alignItems:'center',justifyContent:'center'}}><Icon color={color??(accent&&!tint?c.onSolid:tone.ink)} size={22}/></View>
 <Stack gap={2} style={{flex:1}}><Txt weight="bold" size={16}>{title}</Txt>{!!detail&&<Txt size={14} color={c.muted}>{detail}</Txt>}</Stack>{!!badge&&<Tag label={badge}/>}<Arrow size={19} color={c.muted}/>
 </Touch>
}


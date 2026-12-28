import {useLayoutEffect,useMemo,type RefObject} from 'react'
import {Platform,type NativeScrollEvent,type NativeSyntheticEvent,type ScrollView} from 'react-native'
import type {Route} from '../core/types'

type Place={y:number;tile?:string}

// Back and Forward reuse the original journey entry. A new visit, child or
// account gets a fresh list. There is no URL, history-state or disk payload.
export function useListReturn(scroll:RefObject<ScrollView|null>,route:Route,scope:string,routeKey:string){
 const places=useMemo(()=>new WeakMap<Route,Place>(),[scope])
 const list=route.name==='programs'||route.name==='home'||(route.name==='tools'&&!route.sub)?route:undefined
 useLayoutEffect(()=>{
   const place=list&&places.get(list)
   const y=place?.y??0
   const move=()=>scroll.current?.scrollTo({x:0,y,animated:false})
   move()
   if(!list)return
   if(Platform.OS!=='web'){
     // The new native content size can arrive after this layout effect.
     if(!y)return
     const frame=requestAnimationFrame(move)
     return ()=>cancelAnimationFrame(frame)
   }
   const node=scroll.current?.getScrollableNode() as HTMLElement|undefined
   if(!node)return
   const saved:Place=place??{y:0}
   places.set(list,saved)
   const remember=()=>{saved.y=node.scrollTop}
   const select=(event:Event)=>{
     const tile=event.target instanceof Element?event.target.closest<HTMLElement>('[data-testid^="service-"],[data-testid^="program-card-"]'):null
     saved.tile=tile?.dataset.testid
     remember()
   }
   // A tap does not focus a button in every browser. Record both input paths.
   node.addEventListener('focusin',select,true)
   node.addEventListener('click',select,true)
   node.addEventListener('scroll',remember)
   if(saved.tile){
     const tile=Array.from(node.querySelectorAll<HTMLElement>('[data-testid]')).find(el=>el.dataset.testid===saved.tile)
     if(tile){
       tile.focus({preventScroll:true})
       const rect=tile.getBoundingClientRect(),box=node.getBoundingClientRect()
       if(rect.top<box.top+6||rect.bottom>box.bottom-6){
         node.scrollTop+=rect.top<box.top+6?rect.top-box.top-6:rect.bottom-box.bottom+6
       }
     }
   }
   return ()=>{
     node.removeEventListener('focusin',select,true)
     node.removeEventListener('click',select,true)
     node.removeEventListener('scroll',remember)
   }
 },[list,places,routeKey,scroll])
 if(Platform.OS==='web'||!list)return {}
 return {scrollEventThrottle:32,onScroll:(event:NativeSyntheticEvent<NativeScrollEvent>)=>{
   places.set(list,{y:Math.max(0,event.nativeEvent.contentOffset.y)})
 }}
}

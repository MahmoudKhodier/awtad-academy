import {useLayoutEffect} from 'react'
import {Appearance,Platform,useColorScheme} from 'react-native'
import type {Theme} from '../core/session'
import {setScheme} from './palette'

/** Resolve the saved choice and paint the palette before any screen renders. */
export function useAppearance(theme:Theme) {
  const device=useColorScheme()
  const scheme=(theme==='system'?device:theme)==='dark'?'dark' as const:'light' as const
  setScheme(scheme)
  useLayoutEffect(()=>{
    // Native dialogs, keyboards, scrollbars and form controls follow as well.
    if(Platform.OS==='web')document.documentElement.style.colorScheme=scheme
    else Appearance.setColorScheme(theme==='system'?null:theme)
  },[theme,scheme])
  return scheme
}

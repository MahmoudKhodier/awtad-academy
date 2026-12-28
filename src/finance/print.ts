import {Platform} from 'react-native'
import * as FS from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import type {Lang} from '../core/types'
import {uid} from '../core/time'

/** Only the displayed totals go to print. Do not print the surrounding school records. */
export async function printSummary(report:string, lang:Lang, title:string) {
  if (Platform.OS === 'web') {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden','true')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-10000px'
    document.body.appendChild(frame)
    try {
      const doc = frame.contentDocument
      const target = frame.contentWindow
      if (!doc || !target || !target.print) throw new Error('unavailable')
      doc.title = title
      doc.documentElement.lang = lang
      doc.documentElement.dir = lang==='ar' ? 'rtl' : 'ltr'
      const body = doc.createElement('div')
      body.style.cssText = 'white-space:pre-wrap;font:16px/2 sans-serif;padding:20px'
      body.textContent = report
      doc.body.appendChild(body)
      target.addEventListener('afterprint',()=>frame.remove(),{once:true})
      target.print()
    } finally {
      // Some engines return before closing the system print dialog.
      setTimeout(()=>frame.remove(),60_000)
    }
    return
  }
  if (!FS.cacheDirectory || !await Sharing.isAvailableAsync()) throw new Error('unavailable')
  const uri = FS.cacheDirectory + uid('awtad-summary') + '.txt'
  await FS.writeAsStringAsync(uri,report,{encoding:'utf8'})
  await Sharing.shareAsync(uri,{mimeType:'text/plain',UTI:'public.plain-text',dialogTitle:title})
}

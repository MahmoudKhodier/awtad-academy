import {Platform} from 'react-native'
import {getDocumentAsync} from 'expo-document-picker'
import * as FS from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import {readPasted, readWorkbook, SheetError, type Sheet} from './xlsx'

const excel = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function toBase64(bytes:Uint8Array) {
  const parts:string[] = []
  for (let i=0;i<bytes.length;i+=3) {
    const n = bytes[i]<<16|(bytes[i+1] ?? 0)<<8|(bytes[i+2] ?? 0)
    parts.push(alphabet[n>>18]+alphabet[n>>12&63]+(i+1<bytes.length?alphabet[n>>6&63]:'=')+(i+2<bytes.length?alphabet[n&63]:'='))
  }
  return parts.join('')
}
export function fromBase64(text:string) {
  const body = text.replace(/[^A-Za-z0-9+/]/g,''), bytes = new Uint8Array(Math.floor(body.length*3/4))
  let at = 0
  for (let i=0;i<body.length;i+=4) {
    const n = [0,1,2,3].reduce((sum,j) => sum<<6|(i+j<body.length?alphabet.indexOf(body[i+j]):0),0)
    for (const shift of [16,8,0]) if (at<bytes.length) bytes[at++] = n>>shift&255
  }
  return bytes
}

/** The file is read on this device. Only the recognised columns are sent to the academy's server. */
export async function pickSheets():Promise<{name:string; sheets:Sheet[]}|undefined> {
  const result = await getDocumentAsync({type:Platform.OS==='web' ? ['.xlsx','.csv','.tsv',excel,'text/csv'] : [excel,'text/csv','text/comma-separated-values','text/tab-separated-values'],
    base64:false,copyToCacheDirectory:true})
  const asset = result.assets?.[0]
  if (!asset) return
  try {
    if ((asset.file?.size ?? asset.size ?? 0)>8*1024*1024) throw new SheetError('size')
    const bytes = asset.file ? new Uint8Array(await asset.file.arrayBuffer()) :
      fromBase64(await FS.readAsStringAsync(asset.uri,{encoding:'base64'}))
    if (/\.(csv|tsv|txt)$/i.test(asset.name)) return {name:asset.name,sheets:readPasted(decode(bytes))}
    return {name:asset.name,sheets:readWorkbook(bytes)}
  } finally {
    if (Platform.OS==='web') URL.revokeObjectURL(asset.uri)
    else if (FS.cacheDirectory && asset.uri.startsWith(FS.cacheDirectory+'DocumentPicker/'))
      await FS.deleteAsync(asset.uri,{idempotent:true}).catch(() => {})
  }
}
function decode(bytes:Uint8Array) {
  // Arabic Excel often saves CSV in Windows-1256 rather than UTF-8.
  try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch {
    try {return new TextDecoder('windows-1256').decode(bytes)} catch {throw new SheetError('format')}
  }
}

export async function saveWorkbook(bytes:Uint8Array,name:string,title:string) {
  if (Platform.OS==='web') {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>],{type:excel}))
    a.download = name
    try {document.body.appendChild(a); a.click()}
    finally {a.remove(); setTimeout(() => URL.revokeObjectURL(a.href),30_000)}
    return
  }
  if (!FS.cacheDirectory || !await Sharing.isAvailableAsync()) throw new Error('unavailable')
  const uri = FS.cacheDirectory+name
  await FS.writeAsStringAsync(uri,toBase64(bytes),{encoding:'base64'})
  await Sharing.shareAsync(uri,{mimeType:excel,dialogTitle:title})
}

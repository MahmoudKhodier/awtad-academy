import React, {useState} from 'react'
import {Image, Platform} from 'react-native'
import {Download, Eye, Paperclip, Share2} from 'lucide-react-native'
import {Button, Row, Stack, Txt} from '../ui'
import {attachmentInfo} from '../community/materials'
import {exportFile, pickFile} from '../community/files'
import {Meta, SaveError, useCurrentView, useFinance} from './common'

/** Only load file contents at the user's request. No third-party document viewer. */
export function Proof({label, file, change, pending, setPending}: {
  label:string; file:string; change?:(value:string)=>void; pending?:boolean; setPending?:(value:boolean)=>void
}) {
  const {t,busy} = useFinance()
  const current = useCurrentView()
  const [error,setError] = useState('')
  const [expanded,show] = useState(false)
  const [exporting,setExporting] = useState(false)
  const [ratio,setRatio] = useState(1)
  const info = attachmentInfo(file)
  const web = Platform.OS === 'web'
  const saveLabel = web ? t('تنزيل نسخة','Download copy') : t('فتح أو حفظ نسخة','Open or save copy')
  async function choose() {
    if (!current()) return
    setError('')
    setPending?.(true)
    try {
      const selected = await pickFile()
      if (!selected || !current()) return
      show(false)
      change?.(selected.attachment)
    } catch {
      setError(t('اختر صورة JPEG أو PNG أو ملف PDF لا يتجاوز 1.5 ميبيبايت بعد الضغط.',
        'Choose a JPEG, PNG or PDF up to 1.5 MiB after compression.'))
    } finally {
      setPending?.(false)
    }
  }
  async function download() {
    if (!current()) return
    setExporting(true)
    setError('')
    try {
      await exportFile(file, saveLabel)
    } catch {
      setError(t('تعذّر فتح الملف. جرّب جهازًا آخر.', 'Unable to open this file. Try another device.'))
    } finally {
      setExporting(false)
    }
  }
  if (!change && !file) return null
  return <Stack gap={8}>
    <Txt size={15} weight="medium">{label}</Txt>
    {info && <Meta>{info.ext.toUpperCase()} · {Math.ceil(info.bytes/1024)} {t('كيلوبايت','KB')}</Meta>}
    <Row wrap gap={8}>
      {change && <Button label={file ? t('استبدال الملف','Replace file') : t('اختيار ملف','Choose file')}
        icon={Paperclip} variant="outline" compact disabled={busy || pending} onPress={choose}/>}
      {change && !!file && <Button label={t('إزالة الملف','Remove file')} variant="text" compact disabled={busy || pending}
        onPress={()=>{change(''); show(false); setError('')}}/>}
      {info && info.ext!=='pdf' && <Button icon={Eye} variant="soft" compact
        label={expanded ? t('إخفاء الصورة','Hide image') : t('عرض الصورة','View image')}
        onPress={()=>{show(!expanded); setError('')}}/>}
      {info && (!change || info.ext==='pdf') &&
        <Button icon={web?Download:Share2} compact variant="outline" label={saveLabel} onPress={download} disabled={exporting}/>}
    </Row>
    {info && expanded && info.ext!=='pdf' && <Image source={{uri:file}} accessibilityLabel={label} resizeMode="contain"
      style={{width:'100%',aspectRatio:ratio,maxHeight:760}} onLoad={event=>{
        const source = event.nativeEvent.source
        if (source?.width && source.height) setRatio(source.width / source.height)
      }} onError={()=>setError(t('تعذّر عرض الصورة. جرّب نسخة أخرى.', 'Cannot display the image. Try another copy.'))}/>}
    <SaveError text={error}/>
  </Stack>
}

import React, { useState } from 'react'
import { AppState, Image, Linking, Platform } from 'react-native'
import { Download, ExternalLink, Eye, Pause, Play, Share2, Square } from 'lucide-react-native'
import type { Entry, T } from '../core/types'
import { Button, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { Meta, useCommunity } from './common'
import { exportFile, playLibraryAudio, type LibraryPlayer } from './files'
import { matchesFile, validLibraryFile } from './libraryFile'
import { libraryFormat } from './libraryFormats'
import { attachmentInfo, checkedUrl, materialType } from './materials'

export function typeNames(t: T) {
  return {
    book: t('كتاب', 'Book'), file: t('ملف', 'File'), link: t('رابط', 'Link'),
    recording: t('تسجيل', 'Recording'), exam: t('اختبار', 'Exam'),
  }
}

function fileInfo(fields:Entry['fields']) {
  if (!fields.fileKey) return attachmentInfo(fields.attachment)
  if (!validLibraryFile(fields)) return
  const format = libraryFormat(fields.fileMime)
  if (format) return { mime: format.mime, ext: format.ext, bytes: Number(fields.fileBytes) }
}

function sizeLabel(bytes: number, t: T) {
  return bytes >= 1024 * 1024
    ? Number((bytes / (1024 * 1024)).toFixed(1)) + t(' ميبيبايت', ' MiB')
    : Math.ceil(bytes / 1024) + t(' كيلوبايت', ' KiB')
}

function duration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

const formatName = (ext: string) => ext === 'docx' ? 'Word (DOCX)' : ext === 'pptx' ? 'PowerPoint (PPTX)' : ext.toUpperCase()

export function FileActions({ fields,entryId,local }: { fields: Entry['fields']; entryId?:string; local?:string }) {
  const { t, readLibraryFile } = useCommunity()
  const [image, show] = useState('')
  const player = React.useRef<LibraryPlayer | undefined>(undefined)
  const mounted = React.useRef(true)
  const request = React.useRef(0)
  const [playing, setPlaying] = useState<'playing' | 'paused' | ''>('')
  const [time, setTime] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState<'image' | 'audio' | 'save' | ''>('')
  const [ratio, setRatio] = useState(1)
  const info = fileInfo(fields)
  const audio = info?.mime.startsWith('audio/')
  const picture = info?.mime.startsWith('image/')
  function stop() {
    request.current++
    player.current?.close()
    player.current = undefined
    setTime('')
    setPlaying('')
    setPending('')
  }
  React.useEffect(() => {
    mounted.current = true
    // Also invalidate a pending read if the recording is left before it loads.
    const hidden = () => { if (document.hidden) stop() }
    if (audio && Platform.OS === 'web') document.addEventListener('visibilitychange', hidden)
    const subscription = audio && Platform.OS !== 'web' ?
      AppState.addEventListener('change', state => { if (state !== 'active') stop() }) : undefined
    return () => {
      mounted.current = false
      if (audio && Platform.OS === 'web') document.removeEventListener('visibilitychange', hidden)
      subscription?.remove()
      request.current++
      player.current?.close()
      player.current = undefined
    }
  }, [audio])
  if (!info) return <NoticeBox tone="error" text={t('الملف غير صالح. اطلب نسخة أخرى.', 'This file is invalid. Ask for another copy.')} />
  const web = Platform.OS === 'web'
  const title = web ? t('تنزيل الملف', 'Download file') : t('حفظ نسخة أو مشاركتها', 'Save or share a copy')
  const playError = t('تعذر تشغيل الصوت هنا. احفظ نسخة للاستماع على جهازك.', 'Audio playback failed. Save a copy to listen on your device.')
  const readError = t('تعذر فتح الملف. جرّب مرة أخرى أو اطلب نسخة جديدة.', 'Could not open the file. Try again or ask for a new copy.')
  async function access(action: 'image' | 'audio' | 'save') {
    if (pending || !mounted.current) return
    setError('')
    if (action === 'image' && image) { show(''); return }
    if (action === 'audio' && player.current) {
      try {
        if (playing === 'playing') { player.current.pause(); setPlaying('paused') }
        else { player.current.resume(); setPlaying('playing') }
      } catch { stop(); setError(playError) }
      return
    }
    if (player.current) stop()
    const id = ++request.current
    const current = () => request.current === id
    setPending(action)
    try {
      const data = fields.fileKey ? local || (entryId && await readLibraryFile?.(entryId,fields.fileKey)) : fields.attachment
      if (!current()) return
      if (!data || fields.fileKey && !matchesFile(fields,data)) throw new Error('STORAGE')
      if (action === 'image') show(data)
      else if (action === 'audio') {
        setPlaying('playing')
        player.current = playLibraryAudio(data, failed => {
          if (!current()) return
          stop()
          if (failed) setError(playError)
        }, (elapsed, total) => {
          if (current()) setTime(duration(elapsed) + ' / ' + duration(total))
        })
      } else await exportFile(data, title, !!fields.fileKey, current)
    } catch {
      if (current()) { stop(); setError(readError) }
    } finally { if (current()) setPending('') }
  }
  return <Stack gap={10}>
    {!!fields.fileName && <Txt natural>{fields.fileName}</Txt>}
    <Meta>{formatName(info.ext) + ' · ' + sizeLabel(info.bytes,t)}</Meta>
    <Row wrap gap={8}>
      {picture && <Button variant="soft" icon={Eye} disabled={!!pending} onPress={() => access('image')}
        label={image ? t('إخفاء الصورة', 'Hide image') : t('عرض الصورة', 'View image')} />}
      {audio && <Button variant="soft" icon={playing === 'playing' ? Pause : Play} disabled={!!pending} onPress={() => access('audio')}
        label={playing === 'playing' ? t('إيقاف مؤقت', 'Pause') : playing === 'paused' ? t('متابعة الاستماع', 'Resume') : t('استماع', 'Listen')} />}
      {(playing || pending === 'audio') && <Button variant="outline" icon={Square} label={t('إيقاف الاستماع', 'Stop playback')} onPress={stop} />}
      <Button variant="outline" icon={web ? Download : Share2} label={title} onPress={() => access('save')} disabled={!!pending} />
    </Row>
    {!!pending && <Txt accessibilityLiveRegion="polite" size={14}>{t('جارٍ تجهيز الملف…','Preparing file…')}</Txt>}
    {!!time && <Txt size={14} style={{writingDirection:'ltr'}}>{time}</Txt>}
    {!!image && picture && <Image accessibilityLabel={fields.title || fields.fileName || t('الصورة', 'Image')}
      source={{ uri:image }} resizeMode="contain" onError={() => {show(''); setError(readError)}}
      onLoad={({ nativeEvent: { source } }) => { if (source?.width && source.height) setRatio(source.width / source.height) }}
      style={{ width: '100%', aspectRatio: ratio, maxHeight: 840, borderRadius: 12 }} />}
    {!!error && <NoticeBox tone="error" text={error} />}
  </Stack>
}

/** No URL is loaded for a thumbnail, confirmation, or review. */
export function Preview({ fields, review = false,entryId }: { fields: Entry['fields']; review?: boolean;entryId?:string }) {
  const { t } = useCommunity()
  const [error, setError] = useState(false)
  const url = checkedUrl(fields.url)
  const type = materialType(fields)
  const info = fileInfo(fields)
  async function open() {
    if (!url) return
    setError(false)
    try {
      if (Platform.OS === 'web') window.open(url.href, '_blank', 'noopener,noreferrer')
      else await Linking.openURL(url.href)
    } catch { setError(true) }
  }
  return <Stack gap={10}>
    <Txt heading natural weight="bold" size={18}>{fields.title}</Txt>
    <Meta>{typeNames(t)[type]}</Meta>
    {!!fields.description && <Txt>{fields.description}</Txt>}
    {!!fields.note && <Stack gap={4} style={{ backgroundColor: c.pale, padding: 12, borderRadius: 12 }}>
      <Txt weight="medium">{t('رسالة لولي الأمر', 'Note for the family')}</Txt>
      <Txt>{fields.note}</Txt>
    </Stack>}
    {fields.attachment || fields.fileKey
      ? review
        ? <Txt>{[fields.fileName, info && formatName(info.ext), info && sizeLabel(info.bytes, t)].filter(Boolean).join(' · ')}</Txt>
        : <FileActions key={fields.fileKey || entryId} fields={fields} entryId={entryId} />
      : url ? <>
        <Stack gap={4} style={{ backgroundColor: c.bg, padding: 12, borderRadius: 12 }}>
          <Txt weight="bold" color={c.forest} align="left" style={{ writingDirection: 'ltr' }}>{url.host}</Txt>
          <Txt selectable size={14} align="left" style={{ writingDirection: 'ltr' }}>{url.href}</Txt>
        </Stack>
        {!review && <>
          <Meta>{t('سيفتح الرابط خارج التطبيق. تأكد من الموقع قبل المتابعة.', 'This link opens outside the app. Check the website before continuing.')}</Meta>
          <Button label={type === 'recording' ? t('فتح التسجيل', 'Open recording') :
            type === 'exam' ? t('فتح الاختبار', 'Open exam') : t('فتح الرابط', 'Open link')} icon={ExternalLink} onPress={open} />
        </>}
      </> : <NoticeBox tone="error" text={t('الرابط غير صالح. اطلب رابط HTTPS جديدًا.', 'Invalid link. Ask for a new HTTPS address.')} />}
    {error && <NoticeBox tone="error" text={t('تعذر فتح الرابط. انسخه إلى المتصفح.', 'Could not open the link. Copy it into your browser.')} />}
  </Stack>
}

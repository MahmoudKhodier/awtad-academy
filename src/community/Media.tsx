import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Image, Platform } from 'react-native'
import { ImagePlus, Mic, Play, Square, Trash2 } from 'lucide-react-native'
import type { T } from '../core/types'
import { Button, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { divider, Meta, useCommunity } from './common'
import { pickPhoto } from './files'
import type { MediaDraft } from './model'
import { recordingSeconds, voiceInfo } from './voiceFormat'
import { beginRecording, playClip } from './voicePlatform'
import { VoiceSession, type Phase } from './voiceSession'

export function categoryLabels(t: T) {
  return { comment: t('تعليق', 'Comment'), answer: t('إجابة', 'Answer'), request: t('طلب', 'Request') }
}

export function mediaLabels(t: T) {
  return { text: t('نص', 'Text'), voice: t('رسالة صوتية', 'Voice note'), image: t('صورة', 'Image'), file: t('ملف PDF', 'PDF') }
}

function watchBlur(onBlur: () => void) {
  if (Platform.OS === 'web') {
    const visibility = () => { if (document.hidden) onBlur() }
    window.addEventListener('blur', onBlur)
    window.addEventListener('pagehide', onBlur)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pagehide', onBlur)
      document.removeEventListener('visibilitychange', visibility)
    }
  }
  const change = AppState.addEventListener('change', value => { if (value !== 'active') onBlur() })
  const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', onBlur) : undefined
  return () => { change.remove(); blur?.remove() }
}

let stopActive: (() => void) | undefined
export function stopListening() {
  stopActive?.()
}

export function VoicePlayer({ voice, seconds }: { voice: string; seconds: string }) {
  const { t } = useCommunity()
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const stop = useRef<() => void>(undefined)
  useEffect(() => {
    const unwatch = watchBlur(() => stop.current?.())
    return () => { unwatch(); stop.current?.() }
  }, [voice])
  const valid = useMemo(() => !!voiceInfo(voice), [voice])
  if (!valid) return <NoticeBox tone="error" text={t('التسجيل غير صالح.', 'Invalid recording.')} />
  function listen() {
    stopListening()
    setFailed(false)
    setPlaying(true)
    let dispose: (() => void) | undefined
    const close = (error = false) => {
      if (stop.current !== close) return
      stop.current = undefined
      if (stopActive === close) stopActive = undefined
      dispose?.()
      setPlaying(false)
      setFailed(error)
    }
    stop.current = stopActive = close
    try { dispose = playClip(voice, close) } catch { close(true) }
  }
  return <Stack gap={6}>
    <Row wrap gap={8}>
      <Button compact variant="outline" icon={playing ? Square : Play}
        label={playing ? t('إيقاف الاستماع', 'Stop playback') : t('استماع', 'Listen')}
        onPress={playing ? () => stop.current?.() : listen} />
      <Meta>{t('رسالة صوتية', 'Voice note') + ' · ' + seconds + t(' ث', ' s')}</Meta>
    </Row>
    {failed && <NoticeBox tone="error" text={t('تعذر تشغيل التسجيل. حاول مرة أخرى.', 'Could not play this recording. Try again.')} />}
  </Stack>
}

export function DraftPreview({ media }: { media: MediaDraft }) {
  const { t } = useCommunity()
  const { clip, image } = media
  if (clip) return <VoicePlayer voice={clip.voice} seconds={clip.voiceSeconds} />
  if (image) return <Image source={{ uri: image.attachment }} resizeMode="contain"
    accessibilityLabel={t('الصورة المرفقة', 'Attached image')} style={{ width: '100%', height: 230, borderRadius: 12, backgroundColor: c.bg }} />
  return null
}

export function MediaEditor({ media, change, setBusy }: {
  media: MediaDraft; change: (draft: MediaDraft) => void; setBusy: (busy: boolean) => void
}) {
  const { t } = useCommunity()
  const [phase, setPhase] = useState<Phase | 'image'>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const session = useRef<VoiceSession>(undefined)
  const picking = useRef(false)
  useEffect(() => {
    const unwatch = watchBlur(() => session.current?.interrupt())
    return () => {
      unwatch()
      session.current?.interrupt(true)
      picking.current = false
    }
  }, [])
  useEffect(() => {
    if (phase !== 'recording') return
    const started = Date.now()
    const timer = setInterval(() => setElapsed(Math.min(recordingSeconds, Math.floor((Date.now() - started) / 1000))), 250)
    return () => clearInterval(timer)
  }, [phase])
  function record() {
    if (session.current || picking.current) return
    stopListening()
    setError('')
    setElapsed(0)
    const current = new VoiceSession(state => {
      setPhase(state.phase)
      setBusy(state.phase !== 'idle')
      if (state.phase === 'idle') session.current = undefined
      if (state.clip) change({ clip: state.clip })
      if (state.error === 'permission') setError(t('اسمح باستخدام الميكروفون ثم حاول مرة أخرى.', 'Allow microphone access and try again.'))
      if (state.error === 'interrupted') setError(t('توقف التسجيل عند مغادرة الشاشة. سجّل من جديد.', 'Recording was interrupted. Record a new message.'))
      if (state.error === 'record') setError(t('تعذر التسجيل. تأكد من الميكروفون واستخدم اتصال HTTPS في المتصفح.', 'Could not record. Check your microphone and use HTTPS in a browser.'))
    })
    session.current = current
    void current.start(beginRecording)
  }
  async function photo() {
    if (session.current || picking.current) return
    picking.current = true
    setError('')
    setBusy(true)
    setPhase('image')
    try {
      const image = await pickPhoto()
      if (picking.current && image) change({ image })
    } catch {
      if (picking.current) setError(t('تعذر تجهيز الصورة. اختر صورة أصغر.', 'Could not prepare this image. Choose a smaller photo.'))
    } finally {
      if (picking.current) { picking.current = false; setPhase('idle'); setBusy(false) }
    }
  }
  function discard() {
    session.current?.interrupt(true)
    session.current = undefined
    stopListening()
    setError('')
    change({})
    setBusy(false)
    setPhase('idle')
  }
  return <Stack gap={8} style={divider()}>
    {media.clip || media.image ? <>
      <DraftPreview media={media} />
      <Button compact variant="text" icon={Trash2} label={media.clip ? t('حذف التسجيل', 'Discard recording') : t('إزالة الصورة', 'Remove image')} onPress={discard} />
    </> : phase === 'idle' ? <>
      <Row wrap gap={8}>
        <Button compact variant="outline" icon={Mic} label={t('تسجيل صوتي', 'Record voice')} onPress={record} />
        <Button compact variant="outline" icon={ImagePlus} label={t('إرفاق صورة', 'Attach image')} onPress={photo} />
      </Row>
      <Meta>{t('التسجيل حتى 40 ثانية. راجع رسالتك قبل الإرسال.', 'Record up to 40 seconds. Review before sending.')}</Meta>
    </> : phase === 'recording' ? <>
      <Txt weight="bold" color={c.danger}>{t('جارٍ التسجيل', 'Recording') + ' · ' + elapsed + ' / ' + recordingSeconds}</Txt>
      <Row wrap>
        <Button variant="danger" icon={Square} label={t('إيقاف التسجيل', 'Stop recording')} onPress={() => void session.current?.stop()} />
        <Button variant="text" label={t('تجاهل', 'Discard')} onPress={discard} />
      </Row>
    </> : <>
      <Meta>{phase === 'image' ? t('جارٍ تجهيز الصورة', 'Preparing image') : phase === 'preparing'
        ? t('جارٍ تجهيز الميكروفون', 'Preparing microphone') : t('جارٍ تجهيز التسجيل', 'Preparing recording')}</Meta>
      {phase !== 'image' && <Button variant="outline" label={t('إلغاء', 'Cancel')} onPress={discard} />}
    </>}
    {!!error && <NoticeBox tone="error" text={error} />}
  </Stack>
}

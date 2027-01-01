import React, { useState } from 'react'
import { Image, View } from 'react-native'
import { Camera, Check, Eye, ImagePlus, ShieldCheck } from 'lucide-react-native'
import { fullDate, timeLabel } from '../core/time'
import type { Entry, Evaluation, Lesson, ScreenProps } from '../core/types'
import { display, lessonName } from '../family/model'
import { Button, Card, Empty, Field, Line, NoticeBox, Row, Section, Stack, Tag, Touch, Txt, c, useLayout } from '../ui'
import { attendedTraining, photoAvailable, trainingPhoto, visiblePhoto, withdrawPhoto } from './training'

function Picture({ uri, label }: { uri:string; label:string }) {
  const { width, height, t } = useLayout()
  const [failed, setFailed] = useState(false)
  const [available, setAvailable] = useState(width)
  const [ratio, setRatio] = useState(1.5)
  if (failed) return <NoticeBox tone="error" text={t('تعذّر عرض الصورة. أغلقها وحاول مجددًا.', 'Could not display this photo. Close it and try again.')} />
  return <Image source={{ uri }} resizeMode="contain" accessibilityLabel={label} accessible
    onLayout={event => setAvailable(event.nativeEvent.layout.width)}
    onLoad={event => {
      const image = event.nativeEvent.source
      if (image?.width && image?.height) setRatio(image.width/image.height)
    }}
    onError={() => setFailed(true)}
    style={{ width:'100%', height:Math.max(140, Math.min(440, available/ratio, height * .52)), borderRadius:14, backgroundColor:c.pale }} />
}

function SharePhoto({ p, report, name }: { p:ScreenProps; report:Evaluation; name:string }) {
  const { busy, t, save, toast } = p
  const [image, setImage] = useState('')
  const [caption, describe] = useState('')
  const [confirmed, confirm] = useState(false)
  const [picking, setPicking] = useState(false)
  const [failed, setFailed] = useState(false)
  const consent = t('حصلت على موافقة الأسرة، ولا يظهر أي طفل آخر في الصورة.', 'I have family consent and no other child is visible.')
  function clear() {
    setImage('')
    confirm(false)
    describe('')
    setFailed(false)
  }
  async function choose() {
    if (picking || busy) return
    toast('')
    setPicking(true)
    setFailed(false)
    try {
      const { pickPhoto } = await import('./files')
      const photo = await pickPhoto()
      if (photo) { clear(); setImage(photo.attachment) }
    } catch { setFailed(true) }
    finally { setPicking(false) }
  }
  async function publish() {
    if (!confirmed || !image || busy || picking) return
    const record = trainingPhoto(report,image,caption)
    if (await save([{collection:'entries',record}],image)) {
      clear()
      toast(t('أُضيفت الصورة إلى ألبوم اللاعب.', 'Photo added to the player’s album.'))
    }
  }
  return <Card gap={12}>
    <Section title={t('صورة لأسرة اللاعب', 'Photo for this family')} subtitle={t('المستلم · أسرة ', 'Recipient · Family of ')+name} />
    {p.demo && <Txt color={c.amber} size={14}>{t('في التجربة استخدم صورة رمزية دون أشخاص.', 'For the demo, use a sample image without people.')}</Txt>}
    {failed && <NoticeBox tone="error" text={t('تعذّر تجهيز الصورة. اختر صورة أصغر واسمح بفتح الصور.', 'Could not prepare the photo. Allow photo access and try a smaller image.')} />}
    {!image ? <Button icon={ImagePlus} disabled={picking || busy} onPress={choose}
      label={picking ? t('جارٍ تجهيز الصورة…','Preparing photo…') : t('اختيار صورة', 'Choose photo')} /> : <>
      <Picture uri={image} label={t('معاينة قبل المشاركة', 'Preview before sharing')} />
      <Field label={t('وصف قصير (اختياري)', 'Short caption (optional)')} value={caption} editable={!busy} maxLength={180} onChangeText={describe} />
      <Touch accessibilityRole="checkbox" accessibilityState={{checked:confirmed}} accessibilityLabel={consent}
        disabled={busy} onPress={()=>confirm(!confirmed)} style={{minHeight:48,justifyContent:'center'}}>
        <Row>
          <View style={{width:24,height:24,borderRadius:6,borderWidth:1,borderColor:c.primary,backgroundColor:confirmed?c.primary:c.white,alignItems:'center',justifyContent:'center'}}>
            {confirmed && <Check size={18} color={c.onSolid} />}
          </View>
          <Txt size={15} weight="medium">{consent}</Txt>
        </Row>
      </Touch>
      <Row wrap>
        <Button label={t('مشاركة مع الأسرة', 'Share with family')} icon={ShieldCheck} onPress={publish} disabled={busy || !confirmed} style={{flexGrow:1}} />
        <Button label={t('إلغاء','Cancel')} variant="outline" disabled={busy} onPress={clear} />
      </Row>
    </>}
  </Card>
}

function Pictures({ p, rows, byId }: { p:ScreenProps; rows:Entry[]; byId:Map<string,Lesson> }) {
  const { actor, data, t, lang, busy, readLibraryFile, save, toast } = p
  const [opened, show] = useState<{id:string;key:string;uri:string}>()
  const [removing, request] = useState('')
  const [loading, waitFor] = useState('')
  const [failed, error] = useState('')
  const [limit, more] = useState(10)
  async function view(e:Entry) {
    if (busy || loading) return
    show(undefined)
    request('')
    error('')
    waitFor(e.id)
    try {
      const uri = await readLibraryFile?.(e.id,e.fields.fileKey)
      if (uri) show({id:e.id,key:e.fields.fileKey,uri})
      else error(e.id)
    } catch { error(e.id) }
    finally { waitFor('') }
  }
  async function remove(e:Entry) {
    if (busy || removing !== e.id) return
    if (await save([{collection:'entries',record:withdrawPhoto(e)}])) {
      request('')
      show(undefined)
      toast(t('سُحبت الصورة من الألبوم.', 'Photo withdrawn from the album.'))
    }
  }
  return <Card gap={14} testID="training-photos">
    <Section title={t('الصور المشتركة', 'Shared photos') + ' · ' + rows.length} />
    {!rows.length && <Empty title={t('لا توجد صور بعد', 'No photos yet')}
      detail={t('تظهر هنا الصور التي يشاركها المدرب مع أسرة هذا اللاعب.', 'Photos the coach shares with this player’s family appear here.')} />}
    {rows.slice(0,limit).map((e,i) => {
      const lesson = byId.get(e.fields.lessonId)
      const when = lesson ? fullDate(lesson.date,lang)+' · '+timeLabel(lesson.time,lang) : ''
      const label = e.fields.caption || t('صورة التمرين ', 'Training photo ')+(rows.length-i)
      const available = photoAvailable(data,e)
      const active = available && opened?.id===e.id && opened.key===e.fields.fileKey
      return <Stack key={e.id} gap={10}>
        {i>0 && <Line />}
        <Row wrap>
          <Stack style={{flexGrow:1,flexBasis:200}} gap={2}>
            <Txt weight="bold" natural align={lang==='ar'?'right':'left'}>{label}</Txt>
            <Txt size={14} color={c.muted}>{when}</Txt>
          </Stack>
          {available ? <Button variant={active?'outline':'soft'} icon={Eye} compact disabled={busy || !!loading}
            label={active?t('إغلاق الصورة','Close photo'):loading===e.id?t('جارٍ الفتح…','Opening…'):t('عرض الصورة','View photo')}
            accessibilityLabel={(active?t('إغلاق الصورة','Close photo'):t('عرض الصورة','View photo'))+' · '+label+' · '+when}
            onPress={()=>active?show(undefined):view(e)} /> : <Tag tone="amber" label={t('محجوبة عن الأسرة','Hidden from family')} />}
        </Row>
        {active && <Picture key={e.id} uri={opened.uri} label={label} />}
        {failed===e.id && <NoticeBox tone="error" text={t('الصورة غير متاحة. حدّث البيانات وحاول مجددًا.', 'Photo unavailable. Refresh and try again.')} />}
        {actor.role!=='parent' && (removing===e.id ? <Stack gap={8} style={{backgroundColor:c.red,padding:14,borderRadius:14}}>
          <Txt weight="medium">{t('سحب هذه الصورة؟ لن تتمكن الأسرة من فتحها مجددًا. قد تبقى نسخ حفظتها من قبل.', 'Withdraw this photo? The family will lose access. Copies already saved may remain.')}</Txt>
          <Row wrap>
            <Button compact variant="danger" disabled={busy} label={t('تأكيد السحب','Confirm withdrawal')} onPress={()=>remove(e)} />
            <Button compact variant="outline" disabled={busy} label={t('إلغاء','Cancel')} onPress={()=>request('')} />
          </Row>
        </Stack> : <Button compact variant="text" label={t('سحب الصورة','Withdraw photo')} disabled={busy}
          accessibilityLabel={t('سحب الصورة','Withdraw photo')+' · '+label+' · '+when} onPress={()=>request(e.id)} />)}
      </Stack>
    })}
    {rows.length>limit && <Button variant="outline" label={t('عرض صور أقدم','Show older photos')} onPress={()=>more(limit+10)} />}
  </Card>
}

export function TrainingAlbum(p:ScreenProps) {
  const { actor, t, data, lang, route, go } = p
  const family = actor.role==='parent', coach = actor.role==='teacher', manager = actor.role==='manager'
  const report = !manager && route.id ? data.evaluations.find(r=>r.id===route.id) : undefined
  const player = family ? p.student : data.students.find(s=>s.id===(manager?route.id:report?.studentId))
  const byId = new Map(data.lessons.filter(l=>l.activity==='football' && !!player && l.studentIds.includes(player.id)).map(l=>[l.id,l]))
  const lesson = report && byId.get(report.lessonId)
  if (!player || (!manager && !actor.studentIds.includes(player.id)) ||
      (!manager && route.id && (!lesson || report?.studentId!==player.id || !report.published)) ||
      (coach && (!report || report.teacherId!==actor.id)) || (!coach && !manager && !family))
    return <Empty title={t('الألبوم غير متاح لهذا الحساب', 'Album unavailable for this account')} />
  const name = display(player,lang)
  const rows = data.entries.filter(e=>e.studentId===player.id && visiblePhoto(data,actor,e) &&
    (!lesson || e.fields.lessonId===lesson.id)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
  const canShare = coach && player.teacherId===actor.id && !!lesson && attendedTraining(data,player.id,actor.id,lesson.id)
  return <Stack style={{width:'100%',maxWidth:780,alignSelf:'center'}}>
    <Card gap={12} style={{backgroundColor:c.nav,borderColor:c.nav}}>
      <Row>
        <View style={{backgroundColor:c.mint,borderRadius:15,padding:12}}><Camera size={26} color={c.forest} /></View>
        <Stack style={{flex:1}} gap={2}>
          <Txt color={c.onNav} size={22} weight="bold" heading>{name}</Txt>
          {lesson && <Txt color={c.onNav} size={15} weight="medium">{lessonName(lesson,lang)}</Txt>}
          <Txt color={c.mint} size={15}>{lesson ? fullDate(lesson.date,lang)+' · '+timeLabel(lesson.time,lang).replace(' ','\u00a0') :
            t('ألبوم التمارين الخاص باللاعب','Private training album')}</Txt>
        </Stack>
      </Row>
      {family && lesson && <Button variant="soft" compact label={t('كل صور اللاعب','All player photos')} onPress={()=>go('reports',{sub:'photos'})} />}
    </Card>
    {coach && report && (canShare ? <SharePhoto key={report.id} p={p} report={report} name={name} /> :
      <NoticeBox text={t('مشاركة الصور متاحة للمدرب المكلّف بعد نشر تقرير يثبت حضور اللاعب في تمرين غير ملغى.', 'Sharing requires the assigned coach and a published record of attendance at a non-cancelled practice.')} />)}
    <Pictures p={p} rows={rows} byId={byId} />
  </Stack>
}

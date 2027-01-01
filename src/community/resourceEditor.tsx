import React, { useState } from 'react'
import { FileText, Paperclip } from 'lucide-react-native'
import { uid } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Section, Stack, Txt } from '../ui'
import { List, Meta, Options, Pick, Review, Unavailable, column, divider, matches, useCommit, useCommunity } from './common'
import { canEdit, saveItem, validText } from './model'
import { assignable, assignmentBatch, checkedUrl, materialType, validMaterial, type Material } from './materials'
import { FileActions, Preview, typeNames } from './preview'
import { pickLibraryFile } from './files'
import { libraryFormat } from './libraryFormats'
import { sampleWorksheet } from './librarySample'
import type { Entry, T } from '../core/types'

function pickMessage(error: unknown, t: T) {
  switch (error instanceof Error ? error.message : '') {
    case 'size': return t('الحد ٢٠ ميبيبايت. اختر ملفًا أصغر أو استخدم رابطًا متاحًا للمستلم.',
      'The limit is 20 MiB. Choose a smaller file or use a link the recipient can open.')
    case 'empty': return t('الملف فارغ. اختر نسخة أخرى.', 'This file is empty. Choose another copy.')
    case 'name': return t('غيّر اسم الملف إلى اسم قصير وبسيط ثم اختره مجددًا.', 'Give the file a short, plain name and choose it again.')
    case 'office': return t('احفظ نسخة DOCX أو PPTX عادية دون كلمة مرور أو وحدات ماكرو ثم اخترها.',
      'Save a standard DOCX or PPTX copy without a password or macros, then choose it again.')
    case 'format': return t('نوع الملف غير مدعوم أو لا يطابق محتواه. اختر نسخة سليمة من الصيغ المذكورة.',
      'The file type is unsupported or does not match its contents. Choose a valid file in a listed format.')
    default: return t('تعذرت قراءة الملف. تأكد من وجوده على الجهاز ثم حاول مجددًا.', 'Could not read the file. Check it is on this device and try again.')
  }
}

export function ResourceEditor() {
  const { t, route, scope, name, person, back, demo } = useCommunity()
  const existing = scope.resources.find(e => e.id === route.id)
  const [original] = useState(existing)
  const initial = original?.fields || {}
  const [title, setTitle] = useState(initial.title || '')
  const [description, describe] = useState(initial.description || '')
  const [type, setType] = useState<Material>(original ? materialType(initial) : 'book')
  const [source, setSource] = useState(!original || initial.attachment || initial.fileKey ? 'file' : 'url')
  const [url, setUrl] = useState(initial.url || '')
  const [file, setFile] = useState<{fields:Entry['fields'];data?:string}>(():{fields:Entry['fields']}=>({
    fields:initial.fileKey ? {fileKey:initial.fileKey,fileBytes:initial.fileBytes,fileMime:initial.fileMime,fileName:initial.fileName} :
      { attachment:initial.attachment||'',fileName:initial.fileName||'' }
  }))
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState('')
  const [approved, approve] = useState(!!original && assignable(original))
  const { commit, waiting, error, clearError } = useCommit()
  if (route.id && (!existing || !canEdit(scope, existing))) return <Unavailable />
  const conflict = original?.updatedAt !== existing?.updatedAt
  const upload = type === 'file' || ((type === 'book' || type === 'recording') && source === 'file')
  const audioOnly = type === 'recording'
  const hasFile = !!(file.fields.attachment || file.fields.fileKey)
  const wrongKind = audioOnly && hasFile && libraryFormat(file.fields.fileMime)?.kind !== 'audio'
  const fields = {
    type, title: title.trim(), description: description.trim(),
    approved: scope.office && type !== 'exam' && approved ? '1' : '0',
    ...(upload ? file.fields : { url: url.trim() }),
  }
  const invalid = !validText(title, 160) || !validText(description)
  const checked = !upload && checkedUrl(url.trim())
  const canSave = !waiting && !picking && !conflict && !pickError && validMaterial(fields)
  function choose(result: NonNullable<Awaited<ReturnType<typeof pickLibraryFile>>>) {
    if (!validText(result.fields.fileName, 240)) throw new Error('name')
    setFile(result)
    setSource('file')
    approve(false)
    const stem = (name: string) => name.replace(/\.[^.]+$/, '').slice(0, 160)
    setTitle(old => !old || (!original && old === stem(file.fields.fileName || '')) ? stem(result.fields.fileName) : old)
  }
  async function pick() {
    setPicking(true)
    setPickError('')
    try {
      clearError()
      const result = await pickLibraryFile(audioOnly)
      if (result) choose(result)
    } catch (err) {
      setPickError(pickMessage(err,t))
    } finally { setPicking(false) }
  }
  return <Card>
    <Section title={existing ? t('تعديل المادة', 'Edit material') : t('إضافة مادة', 'Add material')}
      subtitle={existing?.staffId ? name(person(existing.staffId)) : scope.office ? t('مكتبة الأكاديمية', 'Academy library') : t('مكتبتي', 'My library')} />
    <Options labels={typeNames(t)} value={type} change={v => {
      if (v === type || waiting || picking) return
      if (v === 'recording' && !url) setSource('file')
      setType(v); setPickError(''); approve(false)
    }} />
    <Field label={t('العنوان', 'Title')} value={title} onChangeText={setTitle} maxLength={160} />
    {(type === 'book' || audioOnly) && <Options value={source} change={v => {
      if (v === source || waiting || picking) return
      setSource(v); setPickError(''); approve(false)
    }} labels={{ url: audioOnly ? t('رابط التسجيل', 'Recording link') : t('رابط الكتاب', 'Book link'),
      file: audioOnly ? t('ملف صوتي من الجهاز', 'Audio from device') : t('ملف من الجهاز', 'File from device') }} />}
    {upload ? <Stack gap={10}>
      <Stack gap={4}>
        <Txt weight="medium">{t('ملف واحد حتى ٢٠ ميبيبايت', 'One file up to 20 MiB')}</Txt>
        {!audioOnly && <Meta>{t('مستندات وصور', 'Documents and images') + ' · PDF · Word (DOCX) · PowerPoint (PPTX) · JPEG · PNG'}</Meta>}
        <Meta>{t('صوت', 'Audio') + ' · MP3 · WAV · M4A · OGG / Opus'}</Meta>
      </Stack>
      <Button variant="outline" disabled={picking || waiting} icon={Paperclip} onPress={pick}
        label={picking ? t('جارٍ تجهيز الملف', 'Preparing file') : hasFile && !wrongKind ? t('اختيار ملف آخر', 'Choose another file') : t('اختيار ملف', 'Choose file')} />
      <Meta>{demo
        ? t('التجربة تحفظ الملفات على هذا الجهاز لكل أدوار العرض. استخدم ملفًا تجريبيًا فقط.', 'Demo files stay on this device across roles. Use sample files only.')
        : t('يبدأ الرفع عند الحفظ. عند التكليف يرى المستلم اسم الملف ومحتواه الأصلي.', 'Upload starts on save. Assigned families see the file name and original contents.')}</Meta>
      {!!pickError && <NoticeBox tone="error" text={pickError} />}
      {wrongKind && <NoticeBox text={t('اختر ملفًا صوتيًا للتسجيل، أو ارجع إلى نوع «ملف» للاحتفاظ بالمستند.', 'Choose audio for a recording, or select File to keep the document.')} />}
      {!!pickError && hasFile && !wrongKind && <Button variant="text" label={t('الاحتفاظ بالملف السابق', 'Keep previous file')} onPress={() => setPickError('')} />}
      {hasFile && !wrongKind && <FileActions key={file.fields.fileKey || file.fields.fileName}
        entryId={existing?.id} fields={{title,...file.fields}} local={file.data} />}
    </Stack> : <>
      <Field label={t('رابط HTTPS', 'HTTPS address')} keyboardType="url" autoCapitalize="none" autoCorrect={false}
        value={url} onChangeText={value => {setUrl(value); approve(false)}} placeholder="https://"
        error={url && !checked ? t('اكتب رابط HTTPS كاملًا دون بيانات دخول، حتى 2048 حرفًا.', 'Use a complete HTTPS address without credentials, up to 2,048 characters.') : undefined}
        hint={t('تأكد أن المستلم يستطيع فتح الرابط. للملفات الأكبر من ٢٠ ميبيبايت استخدم رابطًا.', 'Check the recipient can open this link. Use a link for files over 20 MiB.')} />
      {!!checked && <Txt selectable align="left" style={{ writingDirection: 'ltr' }}>{checked.href}</Txt>}
    </>}
    {demo && upload && !hasFile && !audioOnly && <Button variant="soft" icon={FileText}
      label={t('تجربة ورقة مراجعة بصيغة Word', 'Try a sample Word worksheet')} disabled={waiting || picking}
      onPress={() => { clearError(); setPickError(''); choose(sampleWorksheet(t)) }} />}
    <Field label={t('وصف المادة (اختياري)', 'Description (optional)')} multiline value={description} onChangeText={describe} maxLength={4000} />
    {type === 'exam' ? <NoticeBox text={t('روابط الاختبارات للعاملين فقط.', 'Exam links are for staff only.')} /> :
      scope.office ? <Pick title={t('اعتماد المادة لإرسالها للطلاب', 'Approve for student assignments')}
        chosen={approved} onPress={() => approve(!approved)} /> :
        <Meta>{t('يجب أن تعتمد الإدارة المادة بعد إضافتها أو تعديلها قبل إرسالها للطلاب.', 'The office must approve new or edited materials before they can be assigned.')}</Meta>}
    {invalid && <NoticeBox tone="error" text={t('استخدم نصًا عاديًا للعنوان والوصف.', 'Use plain text for the title and description.')} />}
    {conflict && <NoticeBox tone="error" text={t('تغيّرت المادة. انسخ تعديلاتك وافتحها من جديد.', 'This material changed. Copy your edits and reopen it.')} />}
    {!!error && <NoticeBox tone="error" text={error} />}
    <Button label={waiting?t('جارٍ حفظ المادة…','Saving material…'):t('حفظ المادة', 'Save material')} disabled={!canSave}
      onPress={() => commit(saveItem(scope, 'resource', fields, uid, existing), t('تم حفظ المادة', 'Material saved'), back, upload?file.data:undefined)} />
  </Card>
}

export function Assignment({ studentId }: { studentId?: string }) {
  const { t, route, scope, studentName, learner, person, name, demo, go } = useCommunity()
  const available = scope.resources.filter(assignable)
  const [ids, choose] = useState<string[]>(() => !studentId && route.id && available.some(e => e.id === route.id) ? [route.id] : [])
  const [target, setTarget] = useState(studentId ?? '')
  const [query, search] = useState('')
  const [studentQuery, findStudent] = useState('')
  const [note, setNote] = useState('')
  const [notes] = useState(() => new Map<string, string>())
  const student = learner(target)
  const selected = available.filter(item => ids.includes(item.id))
  const changed = selected.length !== ids.length
  const students = scope.students.filter(s => matches(studentQuery, s.name, s.nameEn, s.code, s.level))
  const shown = available.filter(e => matches(query, e.fields.title, e.fields.description, e.fields.fileName,
    person(e.staffId)?.name, person(e.staffId)?.nameEn))
  function toggle(id: string) {
    if (ids.includes(id)) choose(ids.filter(key => key !== id))
    else if (ids.length < 6) choose([...ids, id])
  }
  function chooseStudent(id: string) {
    if (target === id) return
    if (target) {
      notes.set(target, note)
      setNote(notes.get(id) ?? '')
    }
    setTarget(id)
  }
  return <Stack>
    <Section title={t('إرسال منهج لطالب', 'Assign study materials')} />
    <Row wrap style={{ alignItems: 'flex-start' }}>
      <Stack style={column}>
        <Card gap={10}>
          <Section title={t('١. اختر الطالب', '1. Choose a student')} />
          {(scope.students.length > 4 || !!studentQuery) && <Field label={t('بحث بالاسم أو الكود', 'Search by name or code')} value={studentQuery} onChangeText={findStudent} />}
          {!!target && !student && <NoticeBox tone="error" text={t('لم يعد الطالب متاحًا. اختر طالبًا آخر.', 'This student is no longer available. Choose another student.')} />}
          {student && <Txt weight="bold">{t('الطالب المحدد', 'Selected student') + ' · ' + studentName(student)}</Txt>}
          <List items={students} step={5} empty={studentQuery ? undefined : t('لا يوجد طلاب متاحون', 'No students available')}
            render={s => <Pick key={s.id} title={studentName(s)} detail={s.level} radio chosen={s.id === target} onPress={() => chooseStudent(s.id)} />} />
        </Card>
      </Stack>
      <Stack style={column}>
        <Card gap={10}>
          <Section title={t('٢. اختر المواد', '2. Choose materials') + ' · ' + selected.length + ' / 6'}
            subtitle={t('حتى 6 مواد معتمدة. الاختبارات غير متاحة للإرسال.', 'Up to six approved items. Exams are excluded.')} />
          {(available.length > 4 || !!query) && <Field label={t('بحث في المواد', 'Search materials')} value={query} onChangeText={search} />}
          <List items={shown} step={6} empty={query ? undefined : t('لا توجد مواد معتمدة للإرسال بعد.', 'No approved materials yet.')}
            render={item => <Pick key={item.id} title={item.fields.title}
              detail={[typeNames(t)[materialType(item.fields)], item.staffId ? name(person(item.staffId)) : t('الأكاديمية', 'Academy')].join(' · ')}
              chosen={ids.includes(item.id)} disabled={!ids.includes(item.id) && ids.length >= 6} onPress={() => toggle(item.id)} />} />
          {!available.length && !ids.length && <>
            {scope.teacher && <Meta>{t('تعتمد الإدارة المواد قبل إرسالها للطلاب.', 'The office must approve materials before you can assign them.')}</Meta>}
            {scope.office && scope.resources.some(e => materialType(e.fields) !== 'exam')
              ? <Button variant="outline" label={t('مراجعة مواد المكتبة', 'Review library materials')} onPress={() => go('library')} />
              : <Button variant="outline" label={t('إضافة مادة', 'Add material')} onPress={() => go('library', { sub: 'edit' })} />}
          </>}
          {changed && <NoticeBox tone="error" text={t('إحدى المواد لم تعد متاحة. امسح الاختيار وراجع القائمة.', 'An item is unavailable. Clear your selection and check the list.')} />}
          {!!ids.length && <Button variant="text" compact label={t('مسح المواد المختارة', 'Clear selected materials')} onPress={() => choose([])} />}
          {student && <Meta>{t('إلى أسرة ', 'For the family of ') + studentName(student)}</Meta>}
          <Field label={t('رسالة لولي الأمر (اختياري)', 'Note for the family (optional)')} multiline maxLength={4000} value={note}
            onChangeText={setNote} error={!validText(note) ? t('استخدم نصًا عاديًا.', 'Use plain text.') : undefined} />
          {!student && <Meta>{t('اختر الطالب أولًا.', 'Choose a student first.')}</Meta>}
          {student && !ids.length && !!available.length && <Meta>{t('اختر مادة واحدة على الأقل.', 'Choose at least one material.')}</Meta>}
          <Review disabled={!student || !selected.length || changed || !validText(note)} label={t('٣. مراجعة الإرسال', '3. Review assignment')}
            inputs={[target, student?.teacherId, student?.code, ids, note, ...selected.map(item => item.fields)]}
            submit={t('إرسال المواد', 'Assign materials')} build={() => assignmentBatch(scope, target, ids, note, uid)}
            success={demo ? t('حُفظت المواد في التجربة', 'Assignment saved in demo') : t('تم إرسال المواد للطالب', 'Materials assigned')}>
            <Txt weight="bold">{t('الطالب', 'Student') + ' · ' + studentName(student)}</Txt>
            {!!note.trim() && <Txt>{note.trim()}</Txt>}
            {selected.map(item => <Stack style={divider()} key={item.id}><Preview fields={item.fields} review /></Stack>)}
          </Review>
        </Card>
      </Stack>
    </Row>
  </Stack>
}

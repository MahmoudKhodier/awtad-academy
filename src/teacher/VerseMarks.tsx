import React, { useState } from 'react'
import { Linking, Platform, Text, View } from 'react-native'
import { getAyah, quranSource, spokenWords, spokenWordCount } from '../../packages/quran'
import { Button, Field, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { ChooseSurah, Detail, grow, Line, Options, passageLabel, top, useTeacher } from './shared'
import { digits, putMark, validMark, type Mark } from './validation'

export function VerseMarks({ marks, onChange }: { marks: Mark[]; onChange?: (marks: Mark[]) => void }) {
  const { t } = useTeacher()
  const status = { practice: t('يحتاج تدريبًا', 'Needs practice'), mastered: t('متقن', 'Mastered') }
  return <Stack gap={10}>
    {!!marks.length && <Txt weight="bold">{t('مواضع التلاوة', 'Recitation marks')}</Txt>}
    {marks.map((m, i) => <Row wrap key={m.surah + '-' + m.ayah + '-' + m.word}>
      <Stack gap={2} style={grow}>
        <Txt>{passageLabel({ surah: m.surah, from: m.ayah, to: m.ayah }, t) +
          (m.word ? t(' · كلمة ', ' · Word ') + m.word : '')}</Txt>
        <Txt color={m.status === 'mastered' ? c.primary : c.amber} size={14}>{status[m.status]}</Txt>
      </Stack>
      {onChange && <Button label={t('إزالة العلامة', 'Remove mark')} variant="outline" compact
        onPress={() => onChange(marks.filter((_, index) => index !== i))} />}
    </Row>)}
  </Stack>
}

export function MarkEditor({ marks, onChange, initialSurah, onClose }: {
  marks: Mark[]; onChange: (marks: Mark[]) => void; initialSurah: number; onClose: () => void
}) {
  const { t } = useTeacher()
  const [surah, setSurah] = useState(initialSurah)
  const [ayah, setAyah] = useState('')
  const [word, setWord] = useState('')
  const [status, setStatus] = useState<Mark['status']>('practice')
  const [error, setError] = useState(false)
  const [sourceError, setSourceError] = useState(false)
  const verse = getAyah(surah, +digits(ayah))
  const newMark = { surah, ayah: +digits(ayah), word: word.trim() ? +digits(word) : undefined, status }
  const valid = /^\d+$/.test(digits(ayah)) && /^\d*$/.test(digits(word)) && validMark(newMark)
  const add = () => {
    if (!valid) { setError(true); return }
    onChange(putMark(marks, newMark))
    onClose()
  }
  return <Line>
    <ChooseSurah value={surah} onChange={s => { setSurah(s); setAyah(''); setWord('') }} />
    <Row wrap style={top}>
      <View style={{ ...grow, flexBasis: 98 }}>
        <Field label={t('رقم الآية', 'Ayah')} value={ayah} keyboardType="number-pad" maxLength={3} onChangeText={v => { setWord(''); setAyah(v) }} />
      </View>
      <View style={{ ...grow, flexBasis: 148 }}>
        <Field label={t('رقم الكلمة (اختياري)', 'Word (optional)')} value={word} keyboardType="number-pad"
          maxLength={3} onChangeText={setWord} />
      </View>
    </Row>
    <Detail>{t('اختر كلمة أو اترك رقمها فارغًا لتحديد الآية كاملة.', 'Tap a word or leave its number blank for the whole ayah.') +
      (verse ? t(' الكلمات من 1 إلى ', ' Words 1 to ') + spokenWordCount(verse.text) : '')}</Detail>
    {verse && <Stack gap={4}>
      <Text style={{ fontFamily: 'AwtadQuran', fontSize: 25, lineHeight: 52, color: c.ink, writingDirection: 'rtl', textAlign: 'right' }}>
        {spokenWords(verse).map((token, i) => {
          const n = token.number
          return <React.Fragment key={i}>{i ? ' ' : ''}{n === undefined ? token.text :
            <Text accessibilityRole="button" accessibilityState={{ selected: n === newMark.word }}
              {...(Platform.OS === 'web' ? {'aria-pressed': n === newMark.word} : {})} accessibilityLabel={t('كلمة ', 'Word ') + n + ' · ' + token.text}
              onPress={() => setWord(n === newMark.word ? '' : String(n))}
              style={n === newMark.word ? { backgroundColor: c.mint, color: c.primary } : undefined}>{token.text}</Text>}
          </React.Fragment>
        })}
      </Text>
      <Row wrap>
        <Button variant="text" compact label={quranSource.name + ' · tanzil.net'} onPress={async () => {
          if (quranSource.url !== 'https://tanzil.net/') { setSourceError(true); return }
          try { await Linking.openURL(quranSource.url); setSourceError(false) } catch { setSourceError(true) }
        }} />
      </Row>
      {sourceError && <NoticeBox tone="error" text={t('تعذّر فتح مصدر النص.', 'Could not open the text source.')} />}
    </Stack>}
    <Options selected={status} onChange={setStatus} labels={{ practice: t('يحتاج تدريبًا', 'Needs practice'), mastered: t('متقن', 'Mastered') }} />
    {error && !valid && <NoticeBox tone="error" text={t('راجع رقم الآية والكلمة.', 'Check the ayah and word numbers.')} />}
    <Row wrap>
      <Button compact variant="soft" label={t('حفظ العلامة', 'Keep mark')} onPress={add} />
      <Button compact variant="outline" label={t('إلغاء', 'Cancel')} onPress={onClose} />
    </Row>
  </Line>
}

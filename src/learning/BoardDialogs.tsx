import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BookOpen, Check, Plus, Trash2 } from 'lucide-react-native';
import { searchAyahs, type Ayah } from '../../packages/quran';
import { ayahName, loadPassage, parseNumber, passageName } from './study';
import { color, Action, Field, Label, Line, Row, Sheet, SmallTitle, useUI, Verse } from './ui';
import type { Passage } from './types';
import { Palette } from './BoardTools';
import { useBoardReferences } from './BoardReferences';
import { positionCaption, textDirection } from './BoardText';
import { textLimit, type Caption, type Ink, type Point } from './ink';

export function CaptionEditor({ existing, at, ink, onSave, onClose }: {
  existing?: Caption; at: Point; ink: Ink; onSave: (label?: Caption) => void; onClose: () => void;
}) {
  const { t } = useUI();
  const [text, setText] = useState(existing?.text ?? '');
  const [paint, setPaint] = useState(existing?.ink ?? ink);
  const clean = text.trim().replace(/\s+/g, ' ');
  function place() {
    if (clean) onSave({ ...positionCaption({ text: clean, ink: paint, at }, at),
      ...(existing?.auto && { auto: true }) });
  }
  return (
    <Sheet title={existing ? t('تعديل النص', 'Edit text') : t('إضافة نص', 'Add text')} onClose={onClose} width={460}>
      <Field autoFocus value={text} onChangeText={setText} maxLength={textLimit}
        style={text.trim() ? { writingDirection: textDirection(text), textAlign: textDirection(text) === 'rtl' ? 'right' : 'left' } : undefined}
        label={t('النص على السبورة', 'Text on the board')}
        placeholder={t('اكتب هنا…', 'Type here…')} returnKeyType="done" onSubmitEditing={place} />
      <Row gap={0}><Palette value={paint} onChange={setPaint} /></Row>
      <Action label={existing ? t('احفظ التعديل', 'Save changes') : t('ضع النص', 'Place text')}
        icon={Check} tone="primary" disabled={!clean} onPress={place} />
      {existing && <Action label={t('احذف النص', 'Delete text')} icon={Trash2} tone="destructive" onPress={() => onSave()} />}
    </Sheet>
  );
}

export function AyahPicker({ passage, current, inserted, onChoose, onClose }: {
  passage: Passage; current: Ayah; inserted?: string; onChoose: (key?: string) => void; onClose: () => void;
}) {
  const { t, lang } = useUI();
  const references = useBoardReferences(current, inserted);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(6);
  const all = useMemo(() => loadPassage(passage), [passage]);
  const results = useMemo(() => {
    if (!query.trim()) return [current, ...all.filter(a => a.key !== current.key)];
    const number = parseNumber(query);
    if (number !== undefined) return all.filter(a => a.ayah === number);
    const matches = new Set(searchAyahs(query, { limit: 6236,
      ...(passage.kind === 'range' && { surah: passage.surah }),
      ...(passage.kind === 'juz' && { juz: passage.juz }),
    }).map(a => a.key));
    return all.filter(a => matches.has(a.key));
  }, [all, current, passage, query]);
  return (
    <Sheet title={t('آية من الورد', 'Ayah from this passage')} onClose={onClose}
      subheading={passageName(passage, lang) + ' · Tanzil.net'}>
      <Label weight="medium" ink={color.forest}>
        {t('ستجد عملك في «سبوراتي» تحت ', 'Find your work in Saved boards under ') + references.board}
      </Label>
      {references.paper && <Label>{references.paper}</Label>}
      {inserted && <Action compact icon={Trash2} label={t('أزل الآية من السبورة', 'Remove ayah from board')}
        onPress={() => onChoose()} />}
      {all.length > 3 && <Field label={t('رقم الآية أو كلمة منها', 'Ayah number or Arabic words')}
        value={query} maxLength={120} onChangeText={s => { setQuery(s); setShown(6); }} />}
      {!results.length && <Label ink={color.muted}>
        {t('لا توجد آية مطابقة في هذا الورد.', 'No matching ayah in this passage.')}
      </Label>}
      {results.slice(0, shown).map((verse, i) => {
        const name = ayahName(verse, lang);
        const selected = inserted === verse.key;
        const button = selected ? t('على السبورة', 'On board') : inserted ? t('استبدل', 'Replace') : t('أدرج', 'Insert');
        return (
          <View key={verse.key} style={{ gap: 8 }}>
            {i > 0 && <Line />}
            <Row wrap style={{ justifyContent: 'space-between' }}>
              <SmallTitle>{name}</SmallTitle>
              <Action compact label={button} icon={selected ? Check : BookOpen} disabled={selected}
                accessibilityLabel={button + ' ' + name} tone={i === 0 && !selected ? 'primary' : 'soft'}
                onPress={() => onChoose(verse.key)} />
            </Row>
            {verse.bismillah && <Verse size={21} center ink={color.forest}>{verse.bismillah}</Verse>}
            <Verse size={23}>{verse.text}</Verse>
          </View>
        );
      })}
      {results.length > shown && <Action compact icon={Plus} label={t('آيات أخرى', 'More ayahs')}
        onPress={() => setShown(shown + 6)} />}
    </Sheet>
  );
}

export function ClearDrawing({ onConfirm, onClose }: { onConfirm: () => void; onClose: () => void }) {
  const { t } = useUI();
  return (
    <Sheet title={t('مسح الرسم؟', 'Clear the drawing?')} onClose={onClose} width={460}>
      <Label>{t(
        'سنزيل الخطوط والنصوص والآية المُدرجة من هذه السبورة فقط. ستبقى ملاحظاتك وتلوين الكلمات.',
        'This removes the strokes, text and inserted ayah from this board. Your notes and word practice will stay.',
      )}</Label>
      <Action tone="destructive" label={t('امسح الرسم', 'Clear drawing')} onPress={onConfirm} />
      <Action label={t('احتفظ بالرسم', 'Keep drawing')} onPress={onClose} />
    </Sheet>
  );
}

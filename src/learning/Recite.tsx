import React from 'react';
import { View } from 'react-native';
import { CirclePause, Headphones, LoaderCircle, Play, RotateCcw, Square, Volume2 } from 'lucide-react-native';
import { reciters } from '../../packages/quran';
import { Action, AlertNote, Choice, color, Label, Row, Sheet, SmallTitle, useUI } from './ui';
import { repetitions } from './study';
import type { PlaybackPrefs } from './types';
import type { Recital } from './useRecital';

export function ReciteButton({ recital, label, onPlay, primary, compact, stretch, tone = primary ? 'audio' : 'soft' }: {
  recital: Recital; label: string; onPlay: () => void; primary?: boolean; compact?: boolean; stretch?: boolean;
  tone?: 'audio' | 'listenOutline' | 'soft';
}) {
  const { t } = useUI();
  const { state, pause, resume, stop } = recital;
  const active = state.phase !== 'idle';
  const loading = state.phase === 'loading';
  const failed = state.phase === 'error';
  const playing = state.phase === 'playing';
  const title = !active ? label
    : failed ? t('أعد المحاولة', 'Retry')
      : playing ? t('إيقاف مؤقت', 'Pause')
        : loading ? t('إلغاء التحميل', 'Cancel loading') : t('استئناف', 'Resume');
  const icon = !active ? Headphones : failed ? RotateCcw : playing ? CirclePause : loading ? LoaderCircle : Play;
  return (
    <View style={{ gap: 7, flexGrow: stretch ? 1 : undefined }}>
      <Row style={{ alignItems: 'stretch', flexGrow: stretch ? 1 : undefined }}>
        <Action label={title} icon={icon} fill compact={compact} tone={tone}
          onPress={!active ? onPlay : playing ? pause : loading ? stop : resume} />
        {active && !loading && (
          <Action label={t('إيقاف', 'Stop')} icon={Square} compact onPress={stop} />
        )}
      </Row>
      {failed && <AlertNote>{t(
        'تعذّر تشغيل التلاوة. تأكّد من اتصالك بالإنترنت ثم حاول مرة أخرى.',
        'The recitation could not play. Check your connection and retry.',
      )}</AlertNote>}
    </View>
  );
}

export function AudioPrefs({ value, onChange, onClose }: {
  value: PlaybackPrefs; onChange: (prefs: PlaybackPrefs) => void; onClose: () => void;
}) {
  const { t } = useUI();
  return (
    <Sheet title={t('إعدادات التلاوة', 'Recitation settings')} onClose={onClose}
      footer={<Action label={t('العودة للمصحف', 'Back to reader')} tone="primary" onPress={onClose} />}>
      <RecitationOptions value={value} onChange={onChange} />
    </Sheet>
  );
}

export function RecitationOptions({ value, onChange, fullPassage = false }: {
  value: PlaybackPrefs; onChange: (prefs: PlaybackPrefs) => void; fullPassage?: boolean;
}) {
  const { ar, n, t } = useUI();
  return (
    <>
      <SmallTitle>{t('القارئ', 'Reciter')}</SmallTitle>
      <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={t('القارئ', 'Reciter')}>
        {reciters.map(r => (
          <Choice key={r.id} title={ar ? r.nameAr : r.nameEn}
            icon={Volume2} selected={value.reciterId === r.id} onPress={() => onChange({ ...value, reciterId: r.id })} />
        ))}
      </View>
      {!fullPassage && <>
        <SmallTitle>{t('استمع إلى', 'Play')}</SmallTitle>
        <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={t('استمع إلى', 'Play')}>
          <Choice title={t('الآية المحددة فقط', 'Only the selected ayah')}
            selected={value.mode === 'single'} onPress={() => onChange({ ...value, mode: 'single' })} />
          <Choice title={t('من الآية المحددة إلى نهاية الورد', 'From this ayah to the end of the passage')}
            selected={value.mode === 'passage'} onPress={() => onChange({ ...value, mode: 'passage' })} />
        </View>
      </>}
      <SmallTitle>{t('مرات تكرار كل آية', 'Plays per ayah')}</SmallTitle>
      <Row>
        {repetitions.map(repeat => (
          <Action key={repeat} label={n(repeat)} checked={repeat === value.repeat} fill
            accessibilityLabel={t('عدد مرات التكرار ', 'Plays per ayah ') + n(repeat)}
            onPress={() => onChange({ ...value, repeat })} tone={repeat === value.repeat ? 'selected' : 'plain'} />
        ))}
      </Row>
      <Label size={13} ink={color.muted}>{t(
        'النص متاح دون إنترنت. تُشغّل التلاوة من EveryAyah عند طلبها.',
        'Text works offline. Recitation streams from EveryAyah when requested.',
      )}</Label>
    </>
  );
}

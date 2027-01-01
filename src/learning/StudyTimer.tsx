import React, { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { CirclePause, Clock3, Play, RotateCcw, Timer, TimerReset, type LucideIcon } from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { Action, AlertNote, color, Field, Label, Row, Sheet, useUI } from './ui';
import { parseNumber } from './study';
import {
  clockText, freshTimer, pauseTimer, remainingTime, startTimer, timerDurations, timerPhase, validDuration,
} from './timer';
import type { Countdown } from './types';
import { themed, pick } from '../ui/palette';

export function ReaderTool({ icon: Icon, label, accessibilityLabel, onPress, tone = 'plain' }: {
  icon: LucideIcon; label: string; accessibilityLabel?: string;
  onPress: () => void; tone?: 'plain' | 'active' | 'done';
}) {
  const [focus, setFocus] = useState(false);
  const ink = tone === 'done' ? color.honey : tone === 'active' ? color.action : color.forest;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={({ pressed }) => [styles.tool, tone === 'active' && { backgroundColor: color.mint },
        tone === 'done' && { backgroundColor: color.cream },
        focus && { borderColor: color.focus }, pressed && { opacity: 0.72 }]}>
      <Icon size={18} color={ink} strokeWidth={1.9} />
      <Label center size={13} weight={tone === 'plain' ? 'medium' : 'bold'} ink={ink} live={tone === 'done'}>
        {label}
      </Label>
    </Pressable>
  );
}

/** The reader and its Quran text need not render on each timer tick. */
function useClock(timer: Countdown) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    function tick() {
      clearTimeout(timeout);
      const current = Date.now();
      setNow(current);
      const left = remainingTime(timer, current);
      if (timer.endAt !== undefined && left > 0) timeout = setTimeout(tick, left % 1000 || 1000);
    }
    tick();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') tick(); });
    return () => { clearTimeout(timeout); listener.remove(); };
  }, [timer]);
  return now;
}

type TimerProps = { timer: Countdown; update: (timer: Countdown) => void };

/** Keep time and pause within reach in the single-ayah reader. */
export function FocusTimer({ timer, update }: TimerProps) {
  const { t, n } = useUI();
  const now = useClock(timer);
  const phase = timerPhase(timer, now);
  if (phase === 'ready') return null;
  const done = phase === 'done';
  const running = phase === 'running';
  return (
    <Row gap={6} style={{ justifyContent: 'space-between' }}>
      <Row gap={5} style={{ flex: 1 }}>
        <Timer color={done ? color.honey : color.action} size={18} />
        <Label weight="bold" size={16} live={done} ink={done ? color.honey : color.forest}
          style={done ? undefined : { writingDirection: 'ltr' }} testID="learn-focus-time">
          {done ? t('انتهى الوقت، أحسنت!', 'Time’s up. Well done!') : clockText(remainingTime(timer, now), n)}
        </Label>
      </Row>
      {!done && <Action compact tone="soft" label={running ? t('توقّف', 'Pause') : t('استئناف', 'Resume')}
        accessibilityLabel={running ? t('توقّف مؤقت للمؤقّت', 'Pause timer') : t('استئناف المؤقّت', 'Resume timer')}
        onPress={() => update(running ? pauseTimer(timer, Date.now()) : startTimer(timer, Date.now()))} />}
      <Action compact tone="quiet" label={t('تصفير', 'Reset')} accessibilityLabel={t('تصفير المؤقّت', 'Reset timer')}
        onPress={() => update(freshTimer(timer.duration))} />
    </Row>
  );
}

export function TimerTool({ timer, update }: TimerProps) {
  const { t, n } = useUI();
  const [open, setOpen] = useState(false);
  const now = useClock(timer);
  const phase = timerPhase(timer, now);
  const finished = phase === 'done';
  const active = phase === 'running' || phase === 'paused';
  const time = clockText(remainingTime(timer, now), n);
  const name = t('مؤقّت التلاوة', 'Recitation timer');
  const caption = phase === 'ready' ? t('المؤقّت', 'Timer')
    : finished ? t('انتهى', 'Done') : time;
  const status = phase === 'paused' ? t('متوقّف', 'Paused') : phase === 'running' ? t('يعمل', 'Running') : caption;
  return (
    <>
      <ReaderTool icon={phase === 'paused' ? CirclePause : finished ? TimerReset : Timer}
        tone={active ? 'active' : finished ? 'done' : 'plain'} label={caption}
        accessibilityLabel={phase === 'ready' ? name : name + ' · ' + status + ' · ' + time}
        onPress={() => setOpen(true)} />
      {open && <TimerSheet timer={timer} update={update} now={now} title={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function TimerSheet({ timer, update, now, title, onClose }: TimerProps & {
  now: number; title: string; onClose: () => void;
}) {
  const { t, n } = useUI();
  const [custom, setCustom] = useState(!timerDurations.some(s => s === timer.duration));
  const [minutes, setMinutes] = useState(n(Math.floor(timer.duration / 60)));
  const [seconds, setSeconds] = useState(n(timer.duration % 60));
  const [preset, setPreset] = useState(timer.duration);
  const phase = timerPhase(timer, now);
  const running = phase === 'running';
  const paused = phase === 'paused';
  const done = phase === 'done';
  const editing = !running && !paused;
  const mins = minutes.trim() ? parseNumber(minutes) : 0;
  const secs = seconds.trim() ? parseNumber(seconds) : 0;
  const entered = mins !== undefined && secs !== undefined && secs < 60 ? mins * 60 + secs : 0;
  const duration = custom ? entered : preset;
  const valid = validDuration(duration);
  const left = editing && (!done || duration !== timer.duration) ? duration * 1000 : remainingTime(timer, now);
  const fraction = valid ? left / (duration * 1000) : 0;
  const clock = clockText(left, n);
  const ring = 2 * Math.PI * 62;
  const status = running ? t('الوقت المتبقّي', 'Time remaining')
    : paused ? t('متوقّف مؤقتًا', 'Paused')
      : done && timer.duration === duration ? t('انتهى الوقت، أحسنت!', 'Time’s up. Well done!') : t('مدّة التلاوة', 'Recitation time');
  const startLabel = paused ? t('استأنف المؤقّت', 'Resume timer')
    : running ? t('أوقف مؤقتًا', 'Pause timer')
      : done ? t('ابدأ من جديد', 'Start again') : t('ابدأ المؤقّت', 'Start timer');
  function startOrPause() {
    if (running) { update(pauseTimer(timer, Date.now())); return; }
    if (!valid) return;
    update(startTimer(paused ? timer : freshTimer(duration), Date.now()));
    onClose();
  }
  function reset() {
    update(freshTimer(timer.duration));
    setPreset(timer.duration);
    setCustom(!timerDurations.some(s => s === timer.duration));
    setMinutes(n(Math.floor(timer.duration / 60)));
    setSeconds(n(timer.duration % 60));
  }
  function choose(value: number) {
    setPreset(value);
    setMinutes(n(Math.floor(value / 60)));
    setSeconds(n(value % 60));
    setCustom(false);
  }
  const footer = (
    <Row style={{ alignItems: 'stretch' }}>
      {phase !== 'ready' && <Action label={t('تصفير', 'Reset')} accessibilityLabel={t('إعادة ضبط المؤقّت', 'Reset timer')}
        compact icon={RotateCcw} onPress={reset} />}
      <Action label={startLabel} icon={running ? CirclePause : Play} fill compact
        tone="primary" onPress={startOrPause} disabled={!valid} />
    </Row>
  );
  return (
    <Sheet title={title} width={450} onClose={onClose} footer={footer}>
      <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 3 }}>
        <Svg width={140} height={140} viewBox="0 0 140 140">
          <Circle cx={70} cy={70} r={62} stroke={color.faint} strokeWidth={9} fill="none" />
          {fraction > 0 && <Circle cx={70} cy={70} r={62} stroke={paused ? pick('#B27D2B','#E0AC5A') : color.action}
            strokeWidth={8} strokeLinecap="round" fill="none" transform="rotate(-90 70 70)"
            strokeDasharray={[ring * fraction, ring]} />}
        </Svg>
        <View style={{ position: 'absolute' }}>
          <Label center weight="bold" size={clock.length > 5 ? 28 : 32} ink={color.forest}
            style={{ writingDirection: 'ltr' }} testID="learn-time">{clock}</Label>
        </View>
      </View>
      <Label center weight="bold" ink={color.forest} size={17} live>{status}</Label>
      {editing && (
        <>
          <Row wrap gap={7}>
            {timerDurations.map(value => {
              const amount = value < 60 ? n(value) + t(' ثانية', ' sec') : n(value / 60) + t(' د', ' min');
              const on = !custom && preset === value;
              return <Action key={value} compact label={amount} tone={on ? 'selected' : 'plain'}
                checked={on} onPress={() => choose(value)} style={{ flexBasis: '29%', flexGrow: 1 }} />;
            })}
          </Row>
          <Action compact label={t('وقت أُحدّده بنفسي', 'Custom time')} icon={Clock3}
            checked={custom} tone={custom ? 'selected' : 'soft'} onPress={() => setCustom(true)} />
          {custom && (
            <>
              <Row>
                <Field label={t('الدقائق', 'Minutes')} selectTextOnFocus keyboardType="number-pad"
                  value={minutes} maxLength={3} onChangeText={setMinutes} />
                <Field label={t('الثواني', 'Seconds')} selectTextOnFocus keyboardType="number-pad"
                  value={seconds} maxLength={2} onChangeText={setSeconds} returnKeyType="go" onSubmitEditing={startOrPause} />
              </Row>
              {!valid && <AlertNote>{t('أدخل وقتًا أكبر من صفر، والثواني من ٠ إلى ٥٩.',
                'Enter a positive time with seconds from 0 to 59.')}</AlertNote>}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

const styles = themed(() => StyleSheet.create({
  tool: {
    minWidth: 0, minHeight: 48, flex: 1, gap: 1, borderRadius: 12, paddingVertical: 3, paddingHorizontal: 2,
    backgroundColor: color.faint, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center',
  },
}));

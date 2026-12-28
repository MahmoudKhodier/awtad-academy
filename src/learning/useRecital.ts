import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { recitationUrl, type Ayah } from '../../packages/quran';
import { createOutput } from './output';
import { createPlayback, quiet } from './playback';

export function useRecital(reciterId: string) {
  const [state, setState] = useState(quiet);
  const engine = useMemo(() => createPlayback(createOutput(), setState), []);
  const active = useRef(false);
  useEffect(() => {
    active.current = !AppState.currentState || AppState.currentState === 'active';
    const listener = AppState.addEventListener('change', status => {
      active.current = status === 'active';
      if (!active.current) engine.pause();
    });
    return () => { active.current = false; listener.remove(); engine.dispose(); };
  }, [engine]);

  const start = useCallback((verses: readonly Ayah[], repetitions = 1, onPlayed?: (key: string) => void, onFinished?: () => void) => {
    if (!active.current) return;
    engine.start(verses.map(a => ({
      key: a.key, url: recitationUrl(a.surah, a.ayah, reciterId),
    })), repetitions, track => onPlayed?.(track.key), onFinished);
  }, [engine, reciterId]);
  const resume = useCallback(() => { if (active.current) engine.resume(); }, [engine]);
  return { state, start, stop: engine.stop, pause: engine.pause, resume };
}

export type Recital = ReturnType<typeof useRecital>;

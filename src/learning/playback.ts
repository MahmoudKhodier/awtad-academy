/** One user-initiated recitation, independent of any particular audio implementation. */
export type Track = { key: string; url: string };
export type Phase = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
export type Playback = { phase: Phase; key?: string; pass: number; repetitions: number };
export type AudioEvent = 'playing' | 'buffering' | 'paused' | 'ended' | 'error' | 'progress';
export type Report = (event: AudioEvent) => void;

export interface Output {
  open(url: string, report: Report): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}

export const quiet: Playback = { phase: 'idle', pass: 1, repetitions: 1 };

export function createPlayback(output: Output, onChange: (state: Playback) => void, timeoutMs = 20000) {
  let queue: readonly Track[] = [];
  let index = 0;
  let generation = 0;
  let state = quiet;
  let started = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let onPlayed: ((track: Track) => void) | undefined;
  let onFinished: (() => void) | undefined;

  function phase(next: Phase) {
    if (state.phase === next) return;
    state = { ...state, phase: next };
    onChange(state);
  }

  function release() {
    generation++;
    clearTimeout(watchdog);
    try { output.dispose(); } catch {
      // A detached native player can reject both operations. Its callbacks
      // are already invalid, and leaving the reader must still work.
      try { output.pause(); } catch { /* already disconnected */ }
    }
  }

  function stop() {
    release();
    queue = [];
    onPlayed = undefined;
    onFinished = undefined;
    state = quiet;
    onChange(state);
  }

  function fail() {
    release();
    phase('error');
  }

  function watch() {
    clearTimeout(watchdog);
    watchdog = setTimeout(fail, timeoutMs);
  }

  function pauseOutput() {
    try { output.pause(); } catch { fail(); }
  }

  function open(pass: number, repetitions: number) {
    const track = queue[index];
    if (!track) { stop(); return; }
    const current = ++generation;
    started = false;
    state = { phase: 'loading', key: track.key, pass, repetitions };
    onChange(state);
    watch();

    function report(event: AudioEvent) {
      if (current !== generation) return;
      if (event === 'error') { fail(); return; }
      if (state.phase === 'paused') {
        // A pending play() can resolve after the app has gone to the background.
        if (event === 'playing' || event === 'progress') pauseOutput();
        return;
      }
      if (event === 'ended') {
        onPlayed?.(track);
        if (current !== generation) return;
        if (pass < repetitions) open(pass + 1, repetitions);
        else if (++index < queue.length) open(1, repetitions);
        else {
          // A stopped, replaced or empty queue must never count as a full listen.
          const finished = onFinished;
          stop();
          finished?.();
        }
      } else if (event === 'playing' || event === 'progress') {
        started = true;
        watch();
        phase('playing');
      } else if (event === 'buffering') {
        phase('loading');
      } else if (event === 'paused' && started) {
        // An OS interruption can arrive during rebuffering. Ignore stale
        // pause notifications while opening or resuming a clip.
        clearTimeout(watchdog);
        phase('paused');
      }
    }

    try { output.open(track.url, report); }
    catch { fail(); }
  }

  function start(tracks: readonly Track[], repetitions = 1, onComplete?: (track: Track) => void, finished?: () => void) {
    if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 7) {
      throw new RangeError('Expected 1–7 recitations per ayah');
    }
    queue = tracks;
    onPlayed = onComplete;
    onFinished = finished;
    index = 0;
    open(1, repetitions);
  }

  function pause() {
    if (state.phase !== 'playing' && state.phase !== 'loading') return;
    clearTimeout(watchdog);
    phase('paused');
    pauseOutput();
  }

  function resume() {
    if (state.phase === 'error') { open(state.pass, state.repetitions); return; }
    if (state.phase !== 'paused') return;
    started = false;
    phase('loading');
    watch();
    try { output.resume(); } catch { fail(); }
  }

  return { start, pause, resume, stop, dispose: release };
}

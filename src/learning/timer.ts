import type { Countdown } from './types';

export const timerDurations = [30, 60, 120, 180, 300, 600] as const;
export const maxTimerSeconds = 999 * 60 + 59;
export const validDuration = (value: number) =>
  Number.isInteger(value) && value > 0 && value <= maxTimerSeconds;

export function freshTimer(duration = 300): Countdown {
  if (!validDuration(duration)) throw new RangeError('Expected a positive whole number of seconds up to 999:59');
  return { duration, remainingMs: duration * 1000 };
}

export function remainingTime(timer: Countdown, now: number) {
  return timer.endAt === undefined ? timer.remainingMs :
    Math.max(0, Math.min(timer.remainingMs, timer.endAt - now));
}

export function timerPhase(timer: Countdown, now: number) {
  if (!remainingTime(timer, now)) return 'done';
  if (timer.endAt !== undefined) return 'running';
  return timer.remainingMs === timer.duration * 1000 ? 'ready' : 'paused';
}

export function startTimer(timer: Countdown, now: number): Countdown {
  if (timerPhase(timer, now) === 'running') return timer;
  const remainingMs = remainingTime(timer, now) || timer.duration * 1000;
  return { duration: timer.duration, remainingMs, endAt: now + remainingMs };
}

export function pauseTimer(timer: Countdown, now: number): Countdown {
  if (timer.endAt === undefined) return timer;
  return { duration: timer.duration, remainingMs: remainingTime(timer, now) };
}

/** Count real elapsed time after an app restart, backgrounding or a suspended web tab. */
export function restoreTimer(raw: unknown, now: number): Countdown {
  const timer = raw as Countdown | undefined;
  if (!timer || !validDuration(timer.duration) || !Number.isSafeInteger(timer.remainingMs) ||
    timer.remainingMs < 0 || timer.remainingMs > timer.duration * 1000 ||
    (timer.endAt !== undefined && (!Number.isSafeInteger(timer.endAt) || timer.endAt < 0))) return freshTimer();
  const remainingMs = remainingTime(timer, now);
  if (!remainingMs || timer.endAt === undefined) return { duration: timer.duration, remainingMs };
  return { duration: timer.duration, remainingMs, endAt: now + remainingMs };
}

export function clockText(milliseconds: number, format: (value: number) => string) {
  const seconds = Math.ceil(milliseconds / 1000);
  const two = (v: number) => format(v).padStart(2, format(0));
  return two(Math.floor(seconds / 60)) + ':' + two(seconds % 60);
}

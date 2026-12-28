import type { Output, Report } from './playback';

/**
 * Keep the same user-activated HTML media element across verses. A rejected
 * play() promise or a failed network request must be visible to the learner.
 */
export function createOutput(): Output {
  let element: HTMLAudioElement | undefined;
  let report: Report | undefined;
  let generation = 0;

  function play() {
    const epoch = ++generation;
    void element?.play().catch(() => {
      if (epoch === generation) report?.('error');
    });
  }

  return {
    open(url, next) {
      const clip = element ?? new Audio();
      element = clip;
      report = next;
      clip.onplaying = () => next('playing');
      clip.onwaiting = () => next('buffering');
      clip.ontimeupdate = () => {
        if (!clip.paused && !clip.ended && clip.currentTime > 0) next('progress');
      };
      clip.onpause = () => { if (clip.paused && !clip.ended) next('paused'); };
      clip.onended = () => next('ended');
      clip.onerror = () => next('error');
      clip.src = url;
      play();
    },
    pause() { generation++; element?.pause(); },
    resume: play,
    dispose() {
      generation++;
      if (!element) return;
      element.onplaying = element.onwaiting = element.ontimeupdate = element.onpause =
        element.onended = element.onerror = null;
      element.pause();
      element.removeAttribute('src');
      element.load();
      element = undefined;
      report = undefined;
    },
  };
}

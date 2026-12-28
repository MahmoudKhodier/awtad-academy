import { createAudioPlayer } from 'expo-audio';
import type { Output } from './playback';

/** A separate player subscription for each ayah keeps old finish events out of a new recitation. */
export function createOutput(): Output {
  let player: ReturnType<typeof createAudioPlayer> | undefined;
  let subscription: { remove(): void } | undefined;

  function dispose() {
    subscription?.remove();
    subscription = undefined;
    player?.remove();
    player = undefined;
  }

  return {
    open(url, report) {
      dispose();
      const clip = createAudioPlayer(url, { updateInterval: 300 });
      player = clip;
      let previousTime = -1;
      let playing = false;
      subscription = clip.addListener('playbackStatusUpdate', status => {
        if (player !== clip) return;
        if (status.didJustFinish) { report('ended'); return; }
        if (/error|failed/i.test(status.playbackState)) { report('error'); return; }
        if (status.isBuffering) report('buffering');
        else if (status.playing) {
          if (!playing) report('playing');
          else if (status.currentTime !== previousTime) report('progress');
          previousTime = status.currentTime;
        } else if (playing) report('paused');
        playing = status.playing;
      });
      clip.play();
    },
    pause() { player?.pause(); },
    resume() { player?.play(); },
    dispose,
  };
}

import { createAudioPlayer, setAudioModeAsync } from 'expo-audio'
import * as FS from 'expo-file-system/legacy'
import { uid } from '../core/time'
import { libraryInfo } from './attachment'

export type LibraryPlayer = { pause(): void; resume(): void; close(): void }
export type PlayLibraryAudio = (source: string, done: (error: boolean) => void,
  progress: (elapsed: number, total: number) => void) => LibraryPlayer

// Own the local playback copy from the first press, including cancellation
// while a large file is still being written to the application cache.
export const playLibraryAudio: PlayLibraryAudio = (source, done, progress) => {
  const info = libraryInfo(source)
  if (!info?.mime.startsWith('audio/') || !FS.cacheDirectory) throw new Error('format')
  const uri = FS.cacheDirectory + uid('recording') + '.' + info.ext
  let closed = false, paused = false
  let player: ReturnType<typeof createAudioPlayer> | undefined
  let subscription: { remove(): void } | undefined
  const discard = () => FS.deleteAsync(uri, { idempotent: true }).catch(() => {})
  function close() {
    if (closed) return
    closed = true
    subscription?.remove()
    player?.remove()
    void discard()
  }
  async function prepare() {
    await FS.writeAsStringAsync(uri, info!.base64, { encoding: 'base64' })
    if (closed) return discard()
    await setAudioModeAsync({ allowsRecording: false, shouldPlayInBackground: false, playsInSilentMode: true })
    if (closed) return
    player = createAudioPlayer(uri)
    subscription = player.addListener('playbackStatusUpdate', status => {
      if (closed) return
      if (status.didJustFinish) done(false)
      else if (/fail|error/i.test(status.playbackState)) done(true)
      else progress(status.currentTime, status.duration)
    })
    if (!paused) player.play()
  }
  void prepare().catch(() => { if (closed) void discard(); else done(true) })
  return {
    close,
    pause() { paused = true; player?.pause() },
    resume() { paused = false; player?.play() },
  }
}

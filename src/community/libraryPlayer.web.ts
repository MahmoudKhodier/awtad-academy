import { libraryInfo } from './attachment'
import type { PlayLibraryAudio } from './libraryPlayer'
export type { LibraryPlayer } from './libraryPlayer'

export const playLibraryAudio: PlayLibraryAudio = (source, done, progress) => {
  if (!libraryInfo(source)?.mime.startsWith('audio/')) throw new Error('format')
  const audio = new Audio()
  let closed = false, sequence = 0
  audio.onended = () => done(false)
  audio.onerror = () => done(true)
  audio.ontimeupdate = () => progress(audio.currentTime, audio.duration)
  audio.src = source
  function resume() {
    const attempt = ++sequence
    void audio.play().catch(() => { if (!closed && attempt === sequence) done(true) })
  }
  resume()
  return {
    resume, pause() { sequence++; audio.pause() },
    close() {
      if (closed) return
      closed = true
      audio.ontimeupdate = audio.onerror = audio.onended = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    },
  }
}

import { pcmWave, recordingSeconds, sampleRate, voiceBytes, voiceInfo } from './voiceFormat'
import type { Begin } from './voiceSession'

async function encode(blob: Blob) {
  if (!blob.size || blob.size > voiceBytes) throw new Error('size')
  const context = new OfflineAudioContext(1, 1, sampleRate)
  const audio = await context.decodeAudioData(await blob.arrayBuffer())
  const samples = audio.getChannelData(0).subarray(0, recordingSeconds * sampleRate)
  const wave = pcmWave(samples)
  const voice = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reader.onabort = () => reject(new Error('read'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(new Blob([wave], { type: 'audio/wav' }))
  })
  return { voice, voiceSeconds: String(Math.ceil(samples.length / sampleRate)) }
}

// Own the stream on web so late grants and recorder setup failures also release
// every track. The SDK 54 web recorder only exposes the finished object URL.
export const beginRecording: Begin = async (cancelled, interrupt) => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined' || typeof OfflineAudioContext === 'undefined') throw new Error('unsupported')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false })
  } catch {
    throw new Error('permission')
  }
  const stopTracks = () => stream.getTracks().forEach(track => track.stop())
  try {
    if (cancelled() || document.hidden) throw new Error('cancelled')
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 64000 })
    const chunks: Blob[] = []
    let stopping = false
    let failed = false
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    const ended = new Promise<void>(resolve => {
      recorder.onstop = () => {
        stopTracks()
        resolve()
        if (!stopping) interrupt()
      }
      recorder.onerror = () => {
        failed = true
        stopTracks()
        resolve()
        if (!stopping) interrupt()
      }
    })
    stream.getAudioTracks().forEach(track => track.onended = () => { if (!stopping) interrupt() })
    recorder.start()
    return async keep => {
      stopping = true
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } finally {
        stopTracks()
      }
      if (!keep) return
      await ended
      if (cancelled() || failed) return
      return encode(new Blob(chunks, { type: recorder.mimeType }))
    }
  } catch (error) {
    stopTracks()
    throw error
  }
}

export function playClip(voice: string, done: (failed: boolean) => void) {
  if (!voiceInfo(voice)) throw new Error('format')
  const audio = new Audio()
  let closed = false
  audio.onended = () => done(false)
  audio.onerror = () => done(true)
  audio.src = voice
  void audio.play().catch(() => { if (!closed) done(true) })
  return () => {
    closed = true
    audio.onerror = audio.onended = null
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
  }
}

import { Platform } from 'react-native'
import { AudioModule, RecordingPresets, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import * as FS from 'expo-file-system/legacy'
import { uid } from '../core/time'
import { recordingSeconds, voiceBytes, voiceInfo } from './voiceFormat'
import type { Begin } from './voiceSession'

async function removeTemp(uri?: string | null) {
  if (uri && FS.cacheDirectory && uri.startsWith(FS.cacheDirectory))
    await FS.deleteAsync(uri, { idempotent: true }).catch(() => {})
}

const playbackMode = { allowsRecording: false, shouldPlayInBackground: false, playsInSilentMode: true }
let recording = false
export const beginRecording: Begin = async (cancelled, interrupt) => {
  if (!(await requestRecordingPermissionsAsync()).granted) throw new Error('permission')
  if (cancelled() || recording) throw new Error('cancelled')
  recording = true
  let recorder: InstanceType<typeof AudioModule.AudioRecorder> | undefined
  let sub: { remove: () => void } | undefined
  async function release() {
    try {
      sub?.remove()
    } finally {
      try { recorder?.release() } finally {
        await setAudioModeAsync(playbackMode).catch(() => {})
        recording = false
      }
    }
  }
  try {
    await setAudioModeAsync({ ...playbackMode, allowsRecording: true })
    if (cancelled()) throw new Error('cancelled')
    const preset = RecordingPresets.HIGH_QUALITY
    const { android, ios, web, ...common } = preset
    // Direct construction keeps ownership through a pending permission dialog and unmount.
    const current = recorder = new AudioModule.AudioRecorder({
      ...common, ...(Platform.OS === 'ios' ? ios : android), numberOfChannels: 1, bitRate: 64000, isMeteringEnabled: false,
    })
    await current.prepareToRecordAsync()
    if (cancelled()) throw new Error('cancelled')
    sub = current.addListener('recordingStatusUpdate', event => {
      if (event.hasError || event.isFinished) interrupt()
    })
    current.record({ forDuration: recordingSeconds + 1 })
    const started = Date.now()
    return async keep => {
      let uri: string | null = null
      const seconds = Math.max(1, Math.min(recordingSeconds, Math.ceil((Date.now() - started) / 1000)))
      try {
        try {
          uri = current.uri
          sub?.remove()
          sub = undefined
          await current.stop()
          uri = current.uri || uri
        } finally {
          await release()
        }
        if (!keep || !uri || cancelled()) return
        const info = await FS.getInfoAsync(uri)
        if (!info.exists || info.isDirectory || info.size > voiceBytes) throw new Error('size')
        const encoded = await FS.readAsStringAsync(uri, { encoding: 'base64' })
        return { voice: 'data:audio/mp4;base64,' + encoded, voiceSeconds: String(seconds) }
      } finally {
        await removeTemp(uri)
      }
    }
  } catch (error) {
    const uri = recorder?.uri
    try { await release() } finally { await removeTemp(uri) }
    throw error
  }
}

export function playClip(voice: string, done: (failed: boolean) => void) {
  const info = voiceInfo(voice)
  if (!info || !FS.cacheDirectory) throw new Error('format')
  const uri = FS.cacheDirectory + uid('voice') + '.' + info.ext
  let closed = false
  let player: ReturnType<typeof createAudioPlayer> | undefined
  let sub: { remove: () => void } | undefined
  function close() {
    if (closed) return
    closed = true
    sub?.remove()
    player?.remove()
    void removeTemp(uri)
  }
  async function play() {
    await FS.writeAsStringAsync(uri, info!.base64, { encoding: 'base64' })
    if (closed) return removeTemp(uri)
    await setAudioModeAsync(playbackMode)
    if (closed) return
    player = createAudioPlayer(uri)
    sub = player.addListener('playbackStatusUpdate', status => {
      if (status.didJustFinish) done(false)
      else if (/fail|error/i.test(status.playbackState)) done(true)
    })
    player.play()
  }
  void play().catch(() => { if (!closed) done(true) })
  return close
}

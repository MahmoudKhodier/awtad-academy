// Two formats playable by both AVPlayer and ExoPlayer. Browsers convert locally
// to 16 kHz mono PCM so a WebM-only MediaRecorder can still send to iOS.
export const recordingSeconds = 40
export const voiceBytes = 1536 * 1024
export const sampleRate = 16_000
export type Clip = { voice: string; voiceSeconds: string }

export function voiceInfo(value: unknown) {
  if (typeof value !== 'string' || value.length > voiceBytes * 4 / 3 + 24) return
  const header = /^data:audio\/(mp4|wav);base64,/.exec(value)
  if (!header) return
  const base64 = value.slice(header[0].length)
  if (base64.length < 64 || base64.length % 4 || base64.length > voiceBytes * 4 / 3 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64) ||
      (base64.endsWith('==') ? !/[AQgw]==$/.test(base64) :
        base64.endsWith('=') && !/[AEIMQUYcgkosw048]=$/.test(base64))) return
  if (header[1] === 'wav' && base64.startsWith('UklGR')) return { ext: 'wav', base64 }
  // Bytes 4..7 are the ISO BMFF 'ftyp' box type. Ignore the variable box size.
  if (header[1] === 'mp4' && base64.slice(6, 10) === 'Z0eX') return { ext: 'm4a', base64 }
}

export function pcmWave(samples: Float32Array) {
  if (!samples.length || samples.length > recordingSeconds * sampleRate) throw new Error('duration')
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  function tag(offset: number, text: string) {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i)
  }
  tag(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, bytes.length - 44, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true)
  }
  return bytes
}

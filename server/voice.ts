import { recordingSeconds, sampleRate, voiceInfo } from '../src/community/voiceFormat.ts'

function waveSeconds(data: Buffer) {
  if (data.length <= 44 || data.length % 2 ||
      data.toString('latin1', 0, 4) !== 'RIFF' || data.readUInt32LE(4) !== data.length - 8 ||
      data.toString('latin1', 8, 16) !== 'WAVEfmt ' || data.readUInt32LE(16) !== 16 ||
      data.readUInt16LE(20) !== 1 || data.readUInt16LE(22) !== 1 ||
      data.readUInt32LE(24) !== sampleRate || data.readUInt32LE(28) !== sampleRate * 2 ||
      data.readUInt16LE(32) !== 2 || data.readUInt16LE(34) !== 16 ||
      data.toString('latin1', 36, 40) !== 'data' || data.readUInt32LE(40) !== data.length - 44) return
  const seconds = (data.length - 44) / (sampleRate * 2)
  if (seconds <= recordingSeconds) return seconds
}

// Walk only the fixed-depth paths needed for native AAC recordings. Reject
// inconsistent lengths, excessive box counts, multiple tracks and video.
function boxes(data: Buffer) {
  const result = new Map<string, Buffer>()
  let offset = 0
  let count = 0
  while (offset < data.length) {
    if (++count > 128 || data.length - offset < 8) return
    const type = data.toString('latin1', offset + 4, offset + 8)
    let size = data.readUInt32BE(offset)
    let header = 8
    if (size === 1) {
      if (data.length - offset < 16 || data.readUInt32BE(offset + 8) !== 0) return
      size = data.readUInt32BE(offset + 12)
      header = 16
    }
    if (size < header || size > data.length - offset) return
    if (result.has(type) && type !== 'free' && type !== 'skip') return
    result.set(type, data.subarray(offset + header, offset + size))
    offset += size
  }
  return result
}

function aacSeconds(data: Buffer) {
  const root = boxes(data)
  const brand = root?.get('ftyp')
  if (!brand || brand.length < 8 || !['M4A ', 'isom', 'mp42', 'mp41', '3gp4'].includes(brand.toString('latin1', 0, 4)) ||
      !root?.get('mdat')?.length || root.has('moof')) return
  const moov = root.get('moov')
  const track = moov && boxes(moov)?.get('trak')
  const media = track && boxes(track)?.get('mdia')
  const mdia = media && boxes(media)
  if (mdia?.get('hdlr')?.toString('latin1', 8, 12) !== 'soun') return
  const info = mdia.get('minf')
  const table = info && boxes(info)?.get('stbl')
  const entries = table && boxes(table)?.get('stsd')
  if (!entries || entries.length < 44 || entries.readUInt32BE(4) !== 1 ||
      !boxes(entries.subarray(8))?.has('mp4a')) return
  const duration = mdia.get('mdhd')
  if (!duration || duration[0] > 1) return
  const offset = duration[0] === 1 ? 20 : 12
  if (duration.length < offset + (duration[0] ? 12 : 8)) return
  const rate = duration.readUInt32BE(offset)
  const ticks = duration[0] ? Number(duration.readBigUInt64BE(offset + 4)) : duration.readUInt32BE(offset + 4)
  // The AAC encoder may include priming and a trailing packet.
  if (rate && ticks && ticks / rate <= recordingSeconds + 1) return ticks / rate
}

export function voiceDuration(value: unknown) {
  const info = voiceInfo(value)
  if (!info) return
  const buffer = Buffer.from(info.base64, 'base64')
  if (buffer.toString('base64') !== info.base64) return
  const seconds = info.ext === 'wav' ? waveSeconds(buffer) : aacSeconds(buffer)
  if (seconds) return Math.min(recordingSeconds, Math.ceil(seconds))
}

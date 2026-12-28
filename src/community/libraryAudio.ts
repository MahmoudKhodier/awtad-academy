import type { LibraryBytes } from './libraryBytes.ts'

// Skip an optional ID3v2 tag, then require consecutive complete Layer III
// frames. An ID3 tag alone is also found on non-MP3 recordings and artwork.
function mp3(data: LibraryBytes) {
  let pos = 0
  if (data.ascii(0, 3) === 'ID3') {
    const version = data.at(3)
    if (version < 2 || version > 4 || data.length < 10) return false
    for (let i = 6; i < 10; i++) {
      if (data.at(i) >= 128) return false
      pos = pos * 128 + data.at(i)
    }
    pos += version === 4 && (data.at(5) & 16) ? 20 : 10
  }
  let rate = 0
  for (let i = 0; i < 2; i++) {
    if (pos + 4 > data.length) return false
    const flags = data.at(pos + 1), params = data.at(pos + 2)
    const version = (flags >> 3) & 3
    if (data.at(pos) !== 255 || (flags & 0xe6) !== 0xe2 || version === 1) return false
    const bitrate = (version === 3
      ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[params >> 4]
    const hz = [44100, 48000, 32000][(params >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4)
    if (!bitrate || !hz || (rate && rate !== hz)) return false
    rate = hz
    pos += Math.floor((version === 3 ? 144000 : 72000) * bitrate / hz) + ((params >> 1) & 1)
  }
  return pos <= data.length
}

function wave(data: LibraryBytes) {
  if (data.ascii(0, 4) !== 'RIFF' || data.little32(4) !== data.length - 8 || data.ascii(8, 4) !== 'WAVE') return false
  let block = 0, samples = 0, pos = 12
  for (let i = 0; i < 512 && pos + 8 <= data.length; ++i) {
    const key = data.ascii(pos, 4), size = data.little32(pos + 4)
    pos += 8
    if (pos + size > data.length) return false
    if (key === 'fmt ') {
      if (block || size < 16) return false
      const codec = data.little16(pos), channels = data.little16(pos + 2), rate = data.little32(pos + 4)
      const bits = data.little16(pos + 14)
      block = data.little16(pos + 12)
      if (![1, 3, 65534].includes(codec) || (codec === 65534 && size < 40) || !channels || !rate || !bits ||
          block !== channels * Math.ceil(bits / 8) || data.little32(pos + 8) !== rate * block) return false
    }
    if (key === 'data') {
      if (!block || !size || samples || size % block) return false
      samples = size / block
    }
    pos += size + (size & 1)
  }
  return pos === data.length && samples > 0
}

type Box = { start: number; end: number }
function boxes(data: LibraryBytes, parent?: Box, skip = 0) {
  if (!parent) return
  const result = new Map<string, Box>()
  let pos = parent.start + skip, count = 0
  while (pos < parent.end) {
    if (pos + 8 > parent.end || ++count > 256) return
    const key = data.ascii(pos + 4, 4)
    let size = data.big32(pos), header = 8
    if (size === 1) {
      if (pos + 16 > parent.end || data.big32(pos + 8)) return
      size = data.big32(pos + 12)
      header = 16
    }
    if (size < header || pos + size > parent.end || (result.has(key) && !['free', 'skip'].includes(key))) return
    result.set(key, { start: pos + header, end: pos + size })
    pos += size
  }
  return result
}

// Inspect the audio track, not just the ftyp marker shared by MP4 videos.
function m4a(data: LibraryBytes) {
  if (data.ascii(4, 4) !== 'ftyp') return false
  const root = boxes(data, { start: 0, end: data.length })
  const brand = root?.get('ftyp'), media = root?.get('mdat')
  if (!brand || brand.end - brand.start < 8 || !media || media.start === media.end || root?.has('moof')) return false
  const movie = boxes(data, root?.get('moov'))
  const track = boxes(data, movie?.get('trak'))
  const audio = boxes(data, track?.get('mdia'))
  const handler = audio?.get('hdlr')
  if (!handler || handler.end - handler.start < 12 || data.ascii(handler.start + 8, 4) !== 'soun') return false
  const info = boxes(data, audio?.get('minf'))
  const table = boxes(data, info?.get('stbl'))
  const sample = table?.get('stsd')
  if (!sample || sample.end - sample.start < 44 || data.big32(sample.start + 4) !== 1) return false
  const codec = boxes(data, sample, 8)
  return !!(codec?.has('mp4a') || codec?.has('alac'))
}

function ogg(data: LibraryBytes) {
  const serial = data.little32(14)
  let pos = 0
  for (let page = 0; page < 32768 && pos + 27 <= data.length; ++page) {
    if (data.ascii(pos, 5) !== 'OggS\x00' || data.little32(pos + 14) !== serial ||
        data.little32(pos + 18) !== page) return false
    const flags = data.at(pos + 5), segments = data.at(pos + 26)
    if (!segments || pos + 27 + segments > data.length) return false
    if (!page) {
      const packet = pos + 27 + segments
      if (flags !== 2 || !((data.at(pos + 27) >= 19 && data.ascii(packet, 8) === 'OpusHead' && data.at(packet + 9)) ||
          (data.at(pos + 27) >= 30 && data.ascii(packet, 7) === '\x01vorbis' && data.at(packet + 11)))) return false
    } else if (flags & 2) return false
    let length = 0
    for (let n = 0; n < segments; n++) length += data.at(pos + 27 + n)
    pos += 27 + segments + length
    if (flags & 4) return page >= 2 && pos === data.length
  }
  return false
}

export const audioCheck = { mp3, wav: wave, m4a, ogg }

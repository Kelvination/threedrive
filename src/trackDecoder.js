import pako from 'pako'

const DECODE_VALUES = new Array(123).fill(-1)
for (let i = 0; i < 62; i++) {
  const ch = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[i]
  DECODE_VALUES[ch.charCodeAt(0)] = i
}

function base62DecodePolytrack(s) {
  const out = []
  let outPos = 0

  function writeBits(charValue, valueLen, isLast) {
    const byteIndex = Math.floor(outPos / 8)
    while (byteIndex >= out.length) {
      out.push(0)
    }
    const offset = outPos - 8 * byteIndex
    out[byteIndex] |= ((charValue << offset) & 0xFF)
    if (offset > 8 - valueLen && !isLast) {
      const byteIndexNext = byteIndex + 1
      if (byteIndexNext >= out.length) {
        out.push(0)
      }
      out[byteIndexNext] |= (charValue >> (8 - offset)) & 0xFF
    }
    outPos += valueLen
  }

  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code >= DECODE_VALUES.length) {
      return null
    }
    const val = DECODE_VALUES[code]
    if (val === -1) {
      return null
    }
    const valueLen = (val & 30) === 30 ? 5 : 6
    writeBits(val, valueLen, i === s.length - 1)
  }

  return new Uint8Array(out)
}

function toI32(u) {
  return (u & 0x80000000) ? u - 0x100000000 : u
}

function readU8(buf, off) {
  return [buf[off], off + 1]
}

function readU16(buf, off) {
  return [buf[off] | (buf[off + 1] << 8), off + 2]
}

function readU32(buf, off) {
  return [
    buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24),
    off + 4
  ]
}

const CP_IDS = new Set([52, 65, 75, 77])
const START_IDS = new Set([5, 91, 92, 93])

function decodeTrackCode(trackCode) {
  if (trackCode.length < 10 || !trackCode.startsWith('PolyTrack1')) {
    return null
  }
  trackCode = trackCode.substring(10)
  const tdStart = trackCode.indexOf('4p')
  if (tdStart === -1) {
    return null
  }
  const trackDataStr = trackCode.substring(tdStart)

  const step1 = base62DecodePolytrack(trackDataStr)
  if (step1 === null) {
    return null
  }

  let step2
  try {
    step2 = pako.inflate(step1)
  } catch {
    return null
  }

  let step2Str
  try {
    step2Str = new TextDecoder('utf-8').decode(step2)
  } catch {
    return null
  }

  const step3 = base62DecodePolytrack(step2Str)
  if (step3 === null) {
    return null
  }

  let step4
  try {
    step4 = pako.inflate(step3)
  } catch {
    return null
  }

  if (!step4 || step4.length === 0) {
    return null
  }

  const nameLen = step4[0]
  if (1 + nameLen >= step4.length) {
    return null
  }
  const authorLen = step4[1 + nameLen]
  const name = new TextDecoder('utf-8', { fatal: false }).decode(step4.slice(1, 1 + nameLen))
  const authorStart = 2 + nameLen
  const authorEnd = authorStart + authorLen
  const author = authorLen ? new TextDecoder('utf-8', { fatal: false }).decode(step4.slice(authorStart, authorEnd)) : ''
  const trackData = step4.slice(authorEnd)

  return { name, author, trackData }
}

export function decodeTrackData(data) {
  let off = 0
  let env, sunDir, minXU, minYU, minZU, dataBytes

  ;[env, off] = readU8(data, off)
  ;[sunDir, off] = readU8(data, off)
  ;[minXU, off] = readU32(data, off)
  ;[minYU, off] = readU32(data, off)
  ;[minZU, off] = readU32(data, off)

  const minX = toI32(minXU)
  const minY = toI32(minYU)
  const minZ = toI32(minZU)

  ;[dataBytes, off] = readU8(data, off)
  const xBytes = dataBytes & 3
  const yBytes = (dataBytes >> 2) & 3
  const zBytes = (dataBytes >> 4) & 3

  const parts = []
  while (off < data.length) {
    let pid, amount
    ;[pid, off] = readU8(data, off)
    ;[amount, off] = readU32(data, off)

    const blocks = []
    for (let i = 0; i < amount; i++) {
      let x = 0
      for (let j = 0; j < xBytes; j++) {
        x = (x | (data[off + j] << (8 * j))) >>> 0
      }
      off += xBytes

      let y = 0
      for (let j = 0; j < yBytes; j++) {
        y = (y | (data[off + j] << (8 * j))) >>> 0
      }
      off += yBytes

      let z = 0
      for (let j = 0; j < zBytes; j++) {
        z = (z | (data[off + j] << (8 * j))) >>> 0
      }
      off += zBytes

      let rotation, dirVal, color
      ;[rotation, off] = readU8(data, off)
      ;[dirVal, off] = readU8(data, off)
      ;[color, off] = readU8(data, off)

      let cpOrder = null
      if (CP_IDS.has(pid)) {
        ;[cpOrder, off] = readU16(data, off)
      }

      let startOrder = null
      if (START_IDS.has(pid)) {
        ;[startOrder, off] = readU32(data, off)
      }

      blocks.push({
        x: x + minX,
        y: y + minY,
        z: z + minZ,
        rotation,
        dir: dirVal,
        color,
        cpOrder,
        startOrder
      })
    }
    parts.push({ id: pid, amount, blocks })
  }

  return {
    env,
    sunDir,
    minX,
    minY,
    minZ,
    dataBytes,
    parts
  }
}

export function parseTrackCode(trackCode) {
  const track = decodeTrackCode(trackCode)
  if (!track) {
    throw new Error('Failed to decode track code')
  }

  const trackData = decodeTrackData(track.trackData)
  return {
    name: track.name,
    author: track.author,
    ...trackData
  }
}

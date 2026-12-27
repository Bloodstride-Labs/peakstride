import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createPeakstride } from '../web/peakstride.mjs'

const lib = await createPeakstride(await readFile(new URL('../web/peakstride.wasm', import.meta.url)))

// Each window emits one 4-word record per channel: [min, max, energy, count].
// For stereo (channels = 2), each window occupies 2 * 4 = 8 words:
// left (channel 0) starts at word offset 0, right (channel 1) at word offset 4.
function readChannel(records, channels, channel) {
  const windowStride = channels * 4
  const offset = channel * 4
  const out = []
  for (let i = offset; i < records.length; i += windowStride) {
    out.push({
      min: records[i],
      max: records[i + 1],
      energy: records[i + 2],
      count: records[i + 3],
    })
  }
  return out
}

// Five interleaved stereo frames summarized in 2-frame windows:
// two full windows (count = 2) plus a short final window (count = 1).
// Frames: (L, R) = (-4, 10), (6, -20), (-1, 30), (2, -40), (5, 50)
const pcm = Int16Array.of(-4, 10, 6, -20, -1, 30, 2, -40, 5, 50)
const left = readChannel(lib.envelope(pcm, 2, 2), 2, 0)

assert.deepEqual(left, [
  { min: -4n, max: 6n, energy: 52n, count: 2n },
  { min: -1n, max: 2n, energy: 5n, count: 2n },
  { min: 5n, max: 5n, energy: 25n, count: 1n },
])

// A right-only peak (channel 1 in frame 2) changes only the right-channel record
// at offset 4 within that window; every left-channel record is unchanged.
const rightPeakPcm = pcm.slice()
rightPeakPcm[5] = 32767
const leftAfterRightPeak = readChannel(lib.envelope(rightPeakPcm, 2, 2), 2, 0)
assert.deepEqual(leftAfterRightPeak, left)

console.log('left-channel records:', left)

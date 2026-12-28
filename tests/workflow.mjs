import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {run} from '../tools/waveform.mjs'
const raw=await readFile(new URL('../examples/input.wav',import.meta.url))
const input=raw

const index=run(input,2)
assert.equal(index.frames,5)
assert.equal(index.bins[0].energy,'52')
assert.equal(index.bins[1].max,10)
assert.equal(index.bins[5].count,1)
assert.equal(index.bins[5].rms,50)
assert.throws(()=>run(input.subarray(0,-1)))
const bad=Buffer.from(input)
bad[20]=3
assert.throws(()=>run(bad))
assert.throws(()=>run(input,0))

console.log('peakstride workflow checks passed')

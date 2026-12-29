import assert from 'node:assert/strict'
import { load } from '../node.mjs'

const api = await load()
const pcm = Int16Array.of(-32768, 20, 0, 13, 32767)
const blocks = api.envelope(pcm, 1, 2)
const clipped = []
for (let i = 0; i < blocks.length; i += 4) {
  const [low, high] = blocks.subarray(i, i + 2)
  if (low === -32768n || high === 32767n) clipped.push(i / 4)
}
assert.deepEqual(clipped, [0, 2])
assert.equal(blocks.at(-1), 1n)
console.log('Clipped blocks ' + clipped.join(', '))

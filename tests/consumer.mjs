import assert from 'node:assert/strict'
import {load} from '@bloodstride-labs/peakstride'
const api=await load()
assert.equal(api.envelope(Int16Array.of(-5,3),1,2)[2],34n)
import {run} from '@bloodstride-labs/peakstride/workflow'
assert.equal(typeof run,'function')

import {saveIndex,readRange} from '@bloodstride-labs/peakstride'
import {truncate} from 'node:fs/promises'
const pcm=Int16Array.from({length:206},(_,i)=>i%3?32767:-32768)
const levels=await saveIndex('check.peaks',pcm,2,7)
for(const [i,{step,count}] of levels.entries()){
  const actual=await readRange('check.peaks',i,0,count)
  assert.deepEqual(actual.records,api.envelope(pcm,2,step))
  assert.equal(actual.endFrame,103)
}
await assert.rejects(saveIndex('check.peaks',pcm,2,7))
await truncate('check.peaks',32)
await assert.rejects(readRange('check.peaks',0,0,1))

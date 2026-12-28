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

import {viewport} from '@bloodstride-labs/peakstride'
import {readFile} from 'node:fs/promises'
const signal=new Int16Array(8194)
signal[8191]=32767
await saveIndex('tail.peaks',signal,2,8)
const file=new Blob([await readFile('tail.peaks')])
let loaded=0
const tracked={size:file.size,slice(a,b){loaded+=b-a;return file.slice(a,b)}}
const tail=await viewport(tracked,{start:4080,end:4097,pixels:8})
assert.equal(tail.endFrame,4097)
assert.ok(loaded<file.size/4)
assert.equal(tail.records[13],32767n)
const zoomed=await viewport(file,{pixels:50})
assert.equal(zoomed.step,64)
assert.deepEqual(zoomed.records,api.envelope(signal,2,64))
const abort=new AbortController()
abort.abort()
await assert.rejects(viewport(file,{signal:abort.signal}),{name:'AbortError'})
await assert.rejects(viewport(file.slice(0,-1)))

// The viewport used by the demo must reject a superseded request.
const late=new AbortController()
const stalled={size:file.size,slice(a,b){
  return {async arrayBuffer(){late.abort();return file.slice(a,b).arrayBuffer()}}
}}
await assert.rejects(viewport(stalled,{signal:late.signal}),{name:'AbortError'})

import {saveStream} from '@bloodstride-labs/peakstride'
import {readdir} from 'node:fs/promises'
{
  const chunks=[signal.slice(0,20),signal.slice(20,32),signal.slice(32)]
  await saveStream('stream.peaks',chunks,2,8)
  assert.deepEqual(await readFile('stream.peaks'),await readFile('tail.peaks'))
  await assert.rejects(saveStream('stream.peaks',chunks,2,8),{code:'EEXIST'})
  async function* broken(){yield signal;throw Error('input ended early')}
  await assert.rejects(saveStream('bad.peaks',broken(),2,8),/input ended early/)
  await assert.rejects(saveStream('bad.peaks',[],1))
  const ctrl=new AbortController()
  async function* interrupted(){yield signal;ctrl.abort();yield signal}
  await assert.rejects(saveStream('bad.peaks',interrupted(),2,8,{signal:ctrl.signal}),{name:'AbortError'})
  assert.ok(!(await readdir('.')).some(name=>name==='bad.peaks'||name.startsWith('.peakstride-')))
}

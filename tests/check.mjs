import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
let seed = 7811
function next() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed
}
import {createPeakstride} from '../web/peakstride.mjs'
const ps=await createPeakstride(await readFile(new URL('../web/peakstride.wasm',import.meta.url)))
function reference(a, channels, step) {
  const out=[]
  for(let offset=0;offset<a.length;offset+=step*channels) {
    const block=a.subarray(offset,offset+step*channels)
    for(let ch=0;ch<channels;ch++) {
      const s=block.filter((_,i)=>i%channels===ch)
      out.push(Math.min(...s),Math.max(...s),s.reduce((t,v)=>t+v*v,0),s.length)
    }
  }
  return BigInt64Array.from(out,BigInt)
}
for(let i=0;i<500;i++) {
  const c=1+next()%8, frames=next()%331, step=next()%43+1, factor=1+next()%8
  const a=Int16Array.from({length:frames*c+1},()=>next()>>>16).subarray(1)
  if(a.length>=2) a.set([-32768,32767])
  const records=ps.envelope(a,c,step)
  assert.deepEqual(records,reference(a,c,step))
  assert.deepEqual(ps.reduce(records,c,factor),reference(a,c,step*factor))
}
assert.deepEqual([...ps.envelope(new Int16Array(65536).fill(-32768),1,65536)],[-32768n,-32768n,70368744177664n,65536n])
for(const args of [[2,1],[0,1],[1,0],[1,1.5],[65,1]])assert.throws(()=>ps.envelope(Int16Array.of(5),...args))
for(const bad of [[1n],[1n,0n,0n,1n],[0n,0n,-1n,1n],[0n,0n,0n,0n]])assert.throws(()=>ps.reduce(BigInt64Array.from(bad),1,2))
assert.equal(ps.envelope(new Int16Array(),1,3).length,0)
console.log('500 PCM layouts, direct and reduced results, 64-bit energy and rejection checks passed')

{
  const {createPeakstride}=await import('../web/peakstride.mjs')
  const {readFile}=await import('node:fs/promises')
  const api=await createPeakstride(await readFile(new URL('../web/peakstride.wasm',import.meta.url)))
  for(const channels of [1,2,6]){
    const signal=Int16Array.from({length:channels*97},(_,i)=>i%2?32767:-32768+i)
    const expected=api.envelope(signal,channels,16)
    const stream=api.stream(channels,16)
    for(let i=0;i<=97;i++){
      stream.reset()
      assert.deepEqual([...stream.push(signal.subarray(0,i*channels)),
        ...stream.push(signal.subarray(i*channels)),...stream.finish()],[...expected])
      assert.equal(stream.finish().length,0)
      assert.throws(()=>stream.push(signal))
    }
  }
  assert.throws(()=>api.stream(2,8).push(Int16Array.of(1)))
}

{
  const signal=Int16Array.of(0,0,0,0,0,0,0,32767,0,0,0,0,0,0)
  for(let n=0;n<=signal.length;n+=2){
    const detector=ps.silence(2,2,{minimum:2})
    const result=[...detector.push(signal.slice(0,n)),...detector.push(signal.slice(n)),...detector.finish()]
    assert.deepEqual(result,[{start:0,end:2},{start:4,end:7}])
    assert.deepEqual(detector.finish(),[])
    detector.reset()
    assert.deepEqual(detector.push(Int16Array.of(0,0)),[])
  }
}

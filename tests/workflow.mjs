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

{
  const fields=new Map()
  const field=id=>{
    if(!fields.has(id))fields.set(id,{})
    return fields.get(id)
  }
  const view=field('peaks-view')
  let drawn=0
  Object.assign(view,{width:200,height:100,clientWidth:100,getContext:()=>({clearRect(){},fillRect(){drawn++}})})
  const input=field('peaks-file'),info=field('peaks-info')
  const header=new DataView(new ArrayBuffer(24+7*32))
  new Uint8Array(header.buffer).set(new TextEncoder().encode('PEAKIDX1'))
  for(const [i,v] of [32,1,8,3].entries())header.setUint32(8+4*i,v,true)
  input.files=[new Blob([header.buffer])]
  globalThis.document={getElementById:field,querySelectorAll:()=>[]}
  try{
    await import('../web/viewport.mjs')
    await input.onchange()
    assert.match(info.textContent,/Frames 0–31/)
    for(const [key,range] of [['+',/Frames 8–23/],['ArrowRight',/Frames 16–31/],['Home',/Frames 0–31/]]){
      let handled=false
      view.onkeydown({key,preventDefault(){handled=true}})
      assert.ok(handled)
      await new Promise(resolve=>setImmediate(resolve))
      assert.match(info.textContent,range)
    }
    assert.ok(drawn>0)
  }finally{delete globalThis.document}
}

// Keep the README example executable from a fresh checkout.
await import('../examples/first-run.mjs')

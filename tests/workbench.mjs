import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {execute} from '../web/workbench/operation.mjs'
import {config} from '../web/workbench/config.mjs'
const sample=Object.fromEntries(config.fields.map(f=>[f.id,f.value]))
const check=(values={})=>execute({...sample,sample:true,...values},url=>readFile(url))
const result=await check()
assert.ok(result.report!==undefined||result.file)

assert.equal(result.stats.Seconds,1)
assert.equal(result.report.bins.at(-1).count,128)
assert.equal(result.picture.bars.length,840)
await assert.rejects(check({channel:2}))
await assert.rejects(check({audio:new Uint8Array(10)}))

console.log('Peakstride workbench checks passed')

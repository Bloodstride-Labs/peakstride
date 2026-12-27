import { readFile } from 'node:fs/promises'
import { createPeakstride } from '../web/peakstride.mjs'
import { cpus, platform } from 'node:os'
import { performance } from 'node:perf_hooks'

const lib = await createPeakstride(await readFile(new URL('../web/peakstride.wasm', import.meta.url)))
const input = Int16Array.from({length: 48000 * 2 * 10}, (_, i) => (i * 101) % 65536 - 32768)
const records = lib.envelope(input, 2, 256)
const cases = {
  tenSecondsStereo: () => lib.envelope(input, 2, 256).length,
  reduceByEight: () => lib.reduce(records, 2, 8).length
}
console.log(JSON.stringify({cpu:cpus()[0]?.model,platform:platform(),node:process.version}))
for (const [name, run] of Object.entries(cases)) {
  const expected = run()
  for (let i=0; i<10; i++) run()
  const ms = []
  for (let i=0; i<51; i++) {
    const start = performance.now()
    const result = run()
    ms.push(performance.now() - start)
    if (result !== expected) throw Error('Inconsistent result')
  }
  const sorted = [...ms].sort((a,b)=>a-b)
  console.log(JSON.stringify({name,median_ms:sorted[25],p95_ms:sorted[48],ms}))
}

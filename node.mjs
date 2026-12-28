import {readFile} from 'node:fs/promises'
import {createPeakstride} from './web/peakstride.mjs'
export {createPeakstride}
export async function load(){
  return createPeakstride(await readFile(new URL('./web/peakstride.wasm',import.meta.url)))
}

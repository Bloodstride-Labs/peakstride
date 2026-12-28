import {processData} from '../web/workbench/bridge.mjs'
import {readFile,stat} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {createPeakstride} from '../web/peakstride.mjs'
const api=await createPeakstride(await readFile(new URL('../web/peakstride.wasm',import.meta.url)))

export const run=(...args)=>processData(api,...args)

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [source,...options]=process.argv.slice(2)
    if(!source)throw Error('Usage: node tools/waveform.mjs INPUT 2')
    const info=await stat(source)
    if(!info.isFile()||info.size>64*1024*1024)throw Error('Expected a regular file within the size limit')
    const raw=await readFile(source)
    if(raw.length>64*1024*1024)throw Error('File grew beyond the size limit')
    const input=raw
    console.log(JSON.stringify(run(input,...options)))
  }catch(error){
    console.error(error.message)
    process.exitCode=1
  }
}

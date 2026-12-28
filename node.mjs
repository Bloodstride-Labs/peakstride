import {readFile} from 'node:fs/promises'
import {createPeakstride} from './web/peakstride.mjs'
export {createPeakstride,viewport} from './web/peakstride.mjs'
export async function load(){
  return createPeakstride(await readFile(new URL('./web/peakstride.wasm',import.meta.url)))
}

// Portable little-endian records. A fixed header makes all level offsets derivable.
import {open} from 'node:fs/promises'
import {endianness} from 'node:os'

function layout(frames,channels,step){
  if(![frames,channels,step].every(v=>Number.isInteger(v)&&v>0&&v<=2147483647)||channels>64)
    throw RangeError('Invalid index shape')
  const levels=[]
  let offset=24
  for(;;){
    const count=Math.ceil(frames/step)
    levels.push({offset,count,step})
    offset+=count*channels*32
    if(count===1)return {levels,size:offset}
    step*=2
  }
}
export async function saveIndex(path,pcm,channels,step=256){
  if(!(pcm instanceof Int16Array))throw TypeError('Expected Int16Array')
  const frames=pcm.length/channels
  const {levels,size}=layout(frames,channels,step)
  if(size>128*1024*1024)throw RangeError('Index exceeds 128 MiB')
  const api=await load(),file=Buffer.alloc(size)
  file.write('PEAKIDX1',0,'ascii')
  for(const [i,value] of [frames,channels,step,levels.length].entries())file.writeUInt32LE(value,8+4*i)
  let records=api.envelope(pcm,channels,step)
  for(const [i,level] of levels.entries()){
    if(i)records=api.reduce(records,channels,2)
    const block=Buffer.from(records.buffer,records.byteOffset,records.byteLength)
    if(endianness()==='BE')block.swap64()
    block.copy(file,level.offset)
    if(endianness()==='BE')block.swap64()
  }
  const handle=await open(path,'wx')
  try{await handle.writeFile(file)}finally{await handle.close()}
  return levels
}

export async function readRange(path,level,first,count){
  const h=await open(path,'r')
  try{
    async function read(start,len){
      const bytes=Buffer.alloc(len)
      let done=0
      while(done<len){
        const {bytesRead}=await h.read(bytes,done,len-done,start+done)
        if(!bytesRead)throw Error('Truncated waveform index')
        done+=bytesRead
      }
      return bytes
    }
    const header=await read(0,24)
    if(header.toString('latin1',0,8)!=='PEAKIDX1')throw Error('Unknown index format')
    const [frames,channels,step,n]=[8,12,16,20].map(i=>header.readUInt32LE(i))
    const {levels,size}=layout(frames,channels,step)
    if(n!==levels.length||size>128*1024*1024||(await h.stat()).size!==size)throw Error('Invalid index length')
    const info=levels[level]
    if(![level,first,count].every(Number.isSafeInteger)||!info||first<0||count<1||first+count>info.count)
      throw RangeError('Invalid waveform range')
    const raw=await read(info.offset+first*channels*32,count*channels*32)
    if(endianness()==='BE')raw.swap64()
    return {channels,frames,step:info.step,firstFrame:first*info.step,
      endFrame:Math.min(frames,(first+count)*info.step),records:new BigInt64Array(raw.buffer,raw.byteOffset,raw.length/8)}
  }finally{await h.close()}
}

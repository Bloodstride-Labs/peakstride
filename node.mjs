import {readFile} from 'node:fs/promises'
import {createPeakstride} from './web/peakstride.mjs'
export {createPeakstride,viewport,remoteViewport,createViewportCache} from './web/peakstride.mjs'
export async function load(){
  return createPeakstride(await readFile(new URL('./web/peakstride.wasm',import.meta.url)))
}

// Portable little-endian records. A fixed header makes all level offsets derivable.
import {open,link,mkdtemp,unlink,rmdir} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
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

async function exactWrite(handle,bytes,at){
  for(let i=0;i<bytes.length;){
    const {bytesWritten}=await handle.write(bytes,i,bytes.length-i,at+i)
    if(!bytesWritten)throw Error('Index write made no progress')
    i+=bytesWritten
  }
}

async function readBins(handle,offset,size){
  const block=Buffer.alloc(size)
  for(let i=0;i<size;){
    const {bytesRead}=await handle.read(block,i,size-i,offset+i)
    if(!bytesRead)throw Error('Incomplete staged level')
    i+=bytesRead
  }
  if(endianness()==='BE')block.swap64()
  return new BigInt64Array(block.buffer,block.byteOffset,size/8)
}

// The first pass stores only base bins. Upper levels read the preceding
// level in even batches so no complete pair ever crosses a block boundary.
export async function saveStream(path,chunks,channels,step=256,{signal}={}){
  layout(1,channels,step)
  if(step*channels>1048576)throw RangeError('Base window exceeds one million samples')
  signal?.throwIfAborted()
  const api=await load(),stream=api.stream(channels,step)
  const target=resolve(path),directory=await mkdtemp(join(dirname(target),'.peakstride-'))
  const stage=join(directory,'data'),stride=32*channels
  const batch=2*Math.max(1,Math.floor(1048576/(2*stride)))
  let frames=0,pos=24
  try{
    const fd=await open(stage,'wx+')
    async function append(records){
      if(!records.length)return
      signal?.throwIfAborted()
      const bytes=Buffer.from(records.buffer,records.byteOffset,records.byteLength)
      if(endianness()==='BE')bytes.swap64()
      await exactWrite(fd,bytes,pos)
      pos+=bytes.length
    }
    let info
    try{
      const samples=Math.max(channels,Math.min(batch*step,Math.floor(1048576/channels))*channels)
      for await(const chunk of chunks){
        signal?.throwIfAborted()
        if(!(chunk instanceof Int16Array)||chunk.length%channels)throw TypeError('Expected interleaved PCM16 frames')
        frames+=chunk.length/channels
        if(frames&&layout(frames,channels,step).size>134217728)throw RangeError('Index exceeds 128 MiB')
        for(let i=0;i<chunk.length;i+=samples){
          signal?.throwIfAborted()
          await append(stream.push(chunk.subarray(i,i+samples)))
        }
      }
      info=layout(frames,channels,step)
      await append(stream.finish())
      for(const level of info.levels.slice(0,-1)){
        if(pos!==level.offset+level.count*stride)throw Error('Unexpected index offset')
        for(let first=0;first<level.count;first+=batch){
          signal?.throwIfAborted()
          const count=Math.min(batch,level.count-first)
          const records=await readBins(fd,level.offset+first*stride,count*stride)
          await append(api.reduce(records,channels,2))
        }
      }
      if(pos!==info.size)throw Error('Unexpected index size')
      const header=Buffer.alloc(24)
      header.write('PEAKIDX1',0,'ascii')
      for(const [i,value] of [frames,channels,step,info.levels.length].entries())header.writeUInt32LE(value,8+4*i)
      await exactWrite(fd,header,0)
      await fd.sync()
    }finally{await fd.close()}
    signal?.throwIfAborted()
    await link(stage,target)
    return info.levels
  }finally{
    try{await unlink(stage)}catch(error){if(error.code!=='ENOENT')throw error}
    await rmdir(directory)
  }
}

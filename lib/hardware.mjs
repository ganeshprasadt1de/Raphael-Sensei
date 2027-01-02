import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {reviewerFile} from './accelerator.mjs'

const priorities={high:os.constants.priority.PRIORITY_HIGH,normal:0,background:os.constants.priority.PRIORITY_BELOW_NORMAL}
export function priority(pid=0,mode=process.env.RAPHAEL_PRIORITY){
 if(!Object.hasOwn(priorities,mode))return 'unchanged'
 try{
   os.setPriority(pid,priorities[mode])
   const actual=os.getPriority(pid)
   return Object.keys(priorities).find(k=>priorities[k]===actual)||'system'
 }catch{return 'system'}
}
export function cpuPlan(settings,cores=os.availableParallelism()){
 const pct=Number(settings.threadPercent??75)
 if(!Number.isFinite(pct)||pct<1||pct>100)throw Error('Choose a threadPercent from 1 to 100.')
 const total=Math.max(1,Math.floor(cores*pct/100))
 const count=(n,max)=>Number.isInteger(n)&&n>0?Math.min(n,max):max
 const legacy=settings.threadPercent==null&&settings.threads===4&&settings.ocrThreads===12&&settings.repairThreads===8&&settings.gpuLayers===24
 const threads=count(legacy?null:settings.threads,total)
 const share=Math.max(1,Math.floor(total/3))
 const shared=Math.min(threads,share)
 return {threadBudget:total,threads,ocrThreads:count(legacy?null:settings.ocrThreads,total),
   repairThreads:count(legacy?null:settings.repairThreads,total),shared,
   gpuLayers:legacy?'auto':settings.gpuLayers??'auto',
   priority:Object.hasOwn(priorities,settings.priority)?settings.priority:'high'}
}
export function configure(opts){
 const cores=os.availableParallelism()
 Object.assign(opts,cpuPlan(opts,cores))
 opts.gpuUsagePercent=Number(opts.gpuUsagePercent??75)
 if(!Number.isFinite(opts.gpuUsagePercent)||opts.gpuUsagePercent<1||opts.gpuUsagePercent>100)throw Error('Choose a gpuUsagePercent from 1 to 100.')
 for(const [key,value] of Object.entries(opts)){
   if(/Min(RamGiB|VramMiB)$/.test(key)&&(!Number.isInteger(value)||value<(key.endsWith('GiB')?2:1)))throw Error('Invalid memory threshold: '+key)
 }
 opts.gpuMemoryPercent=Number(opts.gpuMemoryPercent??75)
 if(!Number.isFinite(opts.gpuMemoryPercent)||opts.gpuMemoryPercent<1||opts.gpuMemoryPercent>100)throw Error('Choose a gpuMemoryPercent from 1 to 100.')
 process.env.RAPHAEL_PRIORITY=opts.priority
 process.env.OMP_NUM_THREADS=String(opts.threads)
 process.env.RAYON_NUM_THREADS=String(Math.min(3,opts.threads))
 const applied=priority()
 console.log('Hardware: '+opts.threadBudget+' of '+cores+' CPU threads. Priority: '+applied+'.')
}
// On Windows a fresh CUDA process can report its own allocation limit
// even while other applications hold most of the physical video memory.
export function nvidiaMemory(){
 try{return execFileSync('nvidia-smi',['--query-gpu=name,memory.total,memory.free','--format=csv,noheader,nounits'],
   {encoding:'utf8',windowsHide:true,timeout:4000,stdio:['ignore','pipe','ignore']})}catch{return ''}
}
export function gpuStats(usage){
 return usage.split(/\r?\n/).flatMap(line=>{
   const m=line.match(/^(.+),\s*(\d+),\s*(\d+)\s*$/)
   return m&&+m[3]<=+m[2]?[{name:m[1].trim(),total:+m[2],free:+m[3]}]:[]
 })
}
export function bestDevice(text,usage=''){
 const actual=gpuStats(usage)
 const available=[]
 for(const line of text.split(/\r?\n/)){
   const m=line.match(/^\s*((?:CUDA|Vulkan)\d+):\s*(.+)\s+\((\d+) MiB,\s*(\d+) MiB free\)/i)
   if(m&&Number(m[4])<=Number(m[3]))available.push({id:m[1],name:m[2].trim(),total:Number(m[3]),free:Number(m[4])})
 }
 for(const device of available){
   for(const a of actual)if(a.name===device.name&&Math.abs(a.total-device.total)<device.total*.1)
     device.free=Math.min(device.free,a.free)
 }
 return available.sort((a,b)=>b.free-a.free)[0]
}
const adapters=new WeakMap()
export function probe(opts){
 if(opts.gpu==='cpu')return
 try{
   const exe=path.resolve(import.meta.dirname,'..',reviewerFile(opts))
   const known=adapters.get(opts)
   if(known?.exe===exe){
     const [current,other]=gpuStats(nvidiaMemory())
     // A busy GPU at launch can recover before review. Recheck the CUDA
     // allocation limit when the physical reading exceeds the cached sample.
     if(!other&&current?.name===known.name&&current.total===known.physical&&
        current.free<=known.free+known.reserve)
       return {id:known.id,...current,total:known.total,free:Math.max(0,current.free-known.reserve)}
     adapters.delete(opts)
   }
   const run={encoding:'utf8',windowsHide:true,timeout:6000,stdio:['ignore','pipe','ignore']}
   const text=execFileSync(exe,['--list-devices'],run)
   const usage=/NVIDIA/i.test(text)?nvidiaMemory():''
   const device=bestDevice(text,usage)
   const [card,extra]=gpuStats(usage)
   if(device?.id==='CUDA0'&&!extra&&card?.name===device.name&&Math.abs(card.total-device.total)<device.total*.1&&
      text.match(/^\s*(?:CUDA|Vulkan)\d+:/gmi)?.length===1)adapters.set(opts,{exe,...device,physical:card.total,reserve:Math.max(0,card.free-device.free)})
   return device
 }catch{return undefined}
}
export function gpuRoom(device,pct=75){
 if(!device||!device.total)return 0
 return Math.max(0,device.free-Math.ceil(device.total*(100-pct)/100))
}
// Only the model layout is stable across batches. Recheck the file
// identity and available device memory on every allocation.
let reviewHeader
export function prepareReviewHeader(folder){
 const model=path.join(folder,'Qwen3VL-8B-Instruct-Q4_K_M.gguf')
 const stat=fs.statSync(model,{bigint:true})
 const key=[model,stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('|')
 if(reviewHeader?.key===key)return reviewHeader.ready
 const ready=import('node-llama-cpp').then(async({readGgufFileInfo})=>{
   const {architectureMetadata:meta}=await readGgufFileInfo(model)
   return {meta,size:Number(stat.size)}
 })
 reviewHeader={key,ready}
 ready.catch(()=>{if(reviewHeader?.ready===ready)reviewHeader=undefined})
 return ready
}
export async function reviewLayers(device,opts,folder){
 const room=gpuRoom(device,opts.gpuMemoryPercent)
 if(!room||opts.gpu==='cpu')return 0
 const {meta,size}=await prepareReviewHeader(folder)
 const projector=path.join(folder,'mmproj-Qwen3VL-8B-Instruct-F16.gguf')
 const count=meta.block_count+1
 // Reserve space for image embeddings, attention cache and compute buffers.
 // Grouped query attention caches only the key and value heads.
 const attention=meta.attention
 const width=attention?.head_count_kv&&attention.key_length&&attention.value_length?
   attention.head_count_kv*(attention.key_length+attention.value_length):meta.embedding_length*2
 const context=6144*meta.block_count*width*2/2**20
 const space=room-fs.statSync(projector).size/2**20-context-512
 const fraction=Math.min(1,Math.max(0,space/(size/2**20)))
 return Math.min(Number.isInteger(opts.gpuLayers)?opts.gpuLayers:count,Math.floor(count*fraction))
}

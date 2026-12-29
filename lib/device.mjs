import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {cpuPlan,probe,gpuRoom,gpuStats,nvidiaMemory} from './hardware.mjs'
import {localCUDA} from './accelerator.mjs'

const root=path.resolve(import.meta.dirname,'..')
function adapters(){
 if(process.platform!=='win32')return
 try{
   const runtime=path.join(root,'runtime')
   const source=path.join(import.meta.dirname,'Adapters.cs')
   const exe=path.join(runtime,'Adapters.exe')
   const run={windowsHide:true,encoding:'utf8',timeout:8000,stdio:['ignore','pipe','ignore']}
   if(!fs.existsSync(exe)||fs.statSync(exe).mtimeMs<fs.statSync(source).mtimeMs){
     const temp=path.join(runtime,'temp')
     fs.mkdirSync(temp,{recursive:true})
     const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
     execFileSync(compiler,['/nologo','/platform:x64','/reference:System.Web.Extensions.dll','/out:'+exe,source],
       {...run,env:{...process.env,TMP:temp,TEMP:temp}})
   }
   const output=execFileSync(exe,[],run)
   return JSON.parse(output.replace(/^\uFEFF/,''))
 }catch{return undefined}
}

export function preferences(settings){
 const opts={...settings}
 // Older releases shipped a fixed adapter and a half CPU default.
 if(opts.gpuMemoryPercent==null&&opts.adapter===0){
   opts.adapter='auto'
   if(opts.threadPercent===50&&['threads','ocrThreads','repairThreads','gpuLayers'].every(k=>opts[k]==='auto'))opts.threadPercent=75
 }
 opts.gpuUsagePercent??=75
 opts.gpuMemoryPercent??=75
 return opts
}

export function devicePlan(opts,list,device,available=os.availableParallelism()){
 const {threadBudget,threads,ocrThreads,repairThreads,priority}=cpuPlan(opts,available)
 const gpuMemoryPercent=Number(opts.gpuMemoryPercent??75)
 const candidates=(list||[]).filter(a=>Number.isInteger(a.index)&&a.index>=0)
 const chosen=candidates.find(a=>a.index===opts.adapter)||
   candidates.find(a=>a.name===device?.name)||candidates.sort((a,b)=>b.total-a.total)[0]
 const gpu=device||chosen
 return {cpu:os.cpus()[0]?.model,available,threadBudget,threads,ocrThreads,repairThreads,priority,
   graphics:list??null,adapter:opts.vision==='cpu'?null:chosen?.index??(list?null:0),
   gpu:opts.gpu==='cpu'?null:gpu??null,gpuMemoryPercent,gpuUsagePercent:Number(opts.gpuUsagePercent??75),
   ramGiB:Math.round(os.totalmem()/2**30),freeRamGiB:Math.floor(os.freemem()/2**30),
   targetMiB:opts.gpu==='cpu'||!gpu?.total?null:Math.floor(gpu.total*gpuMemoryPercent/100),
   freeWithinTargetMiB:device?gpuRoom(device,gpuMemoryPercent):null}
}

export function refreshHardware(opts,folder=path.join(root,'runtime'),list=adapters(),device=probe(opts)){
 if(device===undefined&&opts.gpu!=='cpu'&&list?.some(a=>/NVIDIA/i.test(a.name)))
   device=gpuStats(nvidiaMemory()).filter(card=>list.some(a=>a.name===card.name)).sort((a,b)=>b.free-a.free)[0]
 const plan=devicePlan(opts,list,device)
 if(plan.adapter==null)opts.vision='cpu'
 else opts.adapter=plan.adapter
 const file=path.join(folder,'hardware.json'),temp=file+'.'+process.pid+'.tmp'
 try{
   fs.mkdirSync(folder,{recursive:true})
   fs.writeFileSync(temp,JSON.stringify(plan,null,2)+'\n')
   fs.renameSync(temp,file)
 }catch(e){
   console.warn('Could not save hardware settings. '+e.message)
   try{fs.unlinkSync(temp)}catch{}
 }
 return plan
}
if(import.meta.main){
 const opts=preferences(JSON.parse(fs.readFileSync(path.join(root,'settings.json'),'utf8').replace(/^\uFEFF/,'')))
 opts.localCUDA=localCUDA(opts)
 refreshHardware(opts)
}

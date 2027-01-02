import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {fork,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'

const root=path.dirname(import.meta.dirname)
const runtime=path.join(root,'runtime')
const python=path.join(runtime,'npu/Scripts/python.exe')
const record=path.join(runtime,'portrait-plan.json')
const digest=data=>createHash('sha256').update(data).digest('hex')
const read=()=>{try{return JSON.parse(fs.readFileSync(record,'utf8'))}catch{return null}}
const stamp=file=>{
 const s=fs.statSync(file,{throwIfNoEntry:false})
 return s&&[s.size,s.mtimeMs]
}
export function eligible(opts,hw){
 return !!(opts.review&&opts.trackCharacters&&!opts.instant&&opts.profile==='quality'&&
   opts.npuPortraits!==false&&opts.gpu!=='cpu'&&hw.gpu&&
   hw.freeRamGiB>=(opts.trackingMinRamGiB??10)&&hw.freeWithinTargetMiB>0)
}
// A change of hardware, budget, runtime or model requires fresh measurements.
export async function identity(opts,hw){
 if(!fs.existsSync(python))return
 try{
   const {stdout}=await promisify(execFile)(python,['-I',path.join(root,'lib/portraits.py'),'--identity'],{windowsHide:true,timeout:15000})
   const device=JSON.parse(stdout)
   if(!device.driver||!device.name||!device.version)return
   const files=['main.mjs','package-lock.json','lib/portraits.py',
     'runtime/reviewer/llama-mtmd-cli.exe','runtime/cuda/llama-mtmd-cli.exe']
   for(const name of fs.readdirSync(path.join(root,'lib')).sort())
     if(/\.(mjs|bin|json)$/.test(name))files.push('lib/'+name)
   for(const dir of ['models','models/magi'])for(const name of fs.readdirSync(path.join(root,dir)).sort())
     if(/\.(onnx|gguf|data)$/.test(name))files.push(dir+'/'+name)
   const {cpu,available,threadBudget,threads,ocrThreads,repairThreads,graphics,adapter,gpuMemoryPercent,gpuUsagePercent,ramGiB}=hw
   const {localCUDA,vision,overlapRepair,overlapDraft,overlapTracking,shared,gpuLayers,priority}=opts
   const limits=Object.keys(opts).filter(k=>/Min(RamGiB|VramMiB)$/.test(k)).sort().map(k=>[k,opts[k]])
   return digest(JSON.stringify([device,process.version,os.release(),cpu,available,threadBudget,threads,ocrThreads,
     repairThreads,graphics,adapter,hw.gpu?.name,gpuMemoryPercent,gpuUsagePercent,ramGiB,localCUDA,vision,
     overlapRepair,overlapDraft,overlapTracking,shared,gpuLayers,priority,limits,
     files.map(f=>[f,stamp(path.join(root,f))]),stamp(path.join(process.env.SystemRoot||'C:/Windows','System32/nvcuda.dll'))]))
 }catch{return undefined}
}
export function bestControl(samples,previous){
 const controls=[samples[0],samples[3]]
 if(previous)controls.push(previous)
 return {total:Math.min(...controls.map(s=>s.total)),first:Math.min(...controls.map(s=>s.first)),
   ready:samples[0].ready.map((_,i)=>Math.min(...controls.map(s=>s.ready?.[i])))}
}
export function winner(samples,previous){
 if(!Array.isArray(samples)||samples.length!==4)return false
 const [a,b,c,d]=samples
 if(!a||!b||!c||!d||a.npu!==false||b.npu!==true||c.npu!==true||d.npu!==false)return false
 if(samples.some(s=>!Number.isFinite(s.total)||!Number.isFinite(s.first)||s.first<=0||s.total<=s.first||
   s.match!==true||s.pages!==5||!Number.isInteger(s.portraits)||s.portraits<=0||s.portraits!==a.portraits||
   !Array.isArray(s.ready)||s.ready.length!==5||s.ready.some((t,i)=>!Number.isFinite(t)||
     t<=(i?s.ready[i-1]:0)||t>s.total)))return false
 // Beat the fastest correct control in both orders, including initial load.
 const best=bestControl(samples,previous)
 return Math.max(b.total,c.total)<best.total*.97&&Math.max(b.first,c.first)<=best.first&&
   best.ready.every((t,i)=>Math.max(b.ready[i],c.ready[i])<=t)
}
export async function automatic(opts,hw,plan=read(),identify=identity){
 if(!eligible(opts,hw)||!plan?.key||!winner(plan.samples,plan.best))return false
 return plan.key===await identify(opts,hw)
}
function save(plan){
 const temp=record+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,JSON.stringify(plan))
 fs.renameSync(temp,record)
}

// Use the reader worker with private, empty caches for every trial.
async function trial(files,npu){
 const base=fs.mkdtempSync(path.join(runtime,'portrait-test-'))
 const book='web-'+'0'.repeat(32)
 let child
 try{
   const input=path.join(base,book,'input')
   fs.mkdirSync(input,{recursive:true})
   const pages=files.map((src,i)=>{
     const file=path.join(input,i+path.extname(src))
     fs.copyFileSync(src,file)
     return file
   })
   const start=performance.now()
   child=fork(path.join(root,'main.mjs'),['--library',base,'--book',book,'--profile','quality','--no-html'],{
     cwd:root,windowsHide:true,serialization:'advanced',stdio:['ignore','ignore','inherit','ipc'],
     env:{...process.env,RAPHAEL_DESKTOP:'',RAPHAEL_WAIT_READY:'1',RAPHAEL_CALIBRATE:npu?'npu':'control',
       RAPHAEL_OVERLAY:JSON.stringify({instant:false,webSearch:false,history:true})}})
   let info
   const run=await new Promise((resolve,reject)=>{
     const results=[],ready=[]
     let first,portraits=0
     const fail=()=>reject(Error('Incomplete calibration'))
     const timer=setTimeout(()=>child.kill(),900000)
     child.once('error',fail)
     child.once('exit',()=>{clearTimeout(timer);fail()})
     child.on('message',m=>{
       if(m.ready){
         if(m.npuPortraits!==npu||!m.calibrationInfo)return fail()
         info=m.calibrationInfo
         child.send(pages.slice(0,1))
       }else if(m.error)fail()
       else if(m.done){
         if(!first&&results.length===1){
           first=performance.now()-start
           child.send(pages.slice(1))
         }else if(first&&results.length===pages.length){
           resolve({npu,total:performance.now()-start,first,ready,portraits,pages:results.length,results})
         }else fail()
       }else if(m.audit){
         ready.push(performance.now()-start)
         if(!m.audit.complete)return fail()
         portraits+=m.audit.people.length
         results.push([digest(m.png||''),digest(JSON.stringify(m.audit))])
       }
     })
   })
   // The standard path never loads OpenVINO. Identify it after the timer.
   const key=info.key||await identity(info.opts,info.hardware)
   if(!key)throw Error('Device unavailable')
   return {...run,key}
 }finally{
   if(child?.pid&&child.exitCode===null&&child.signalCode===null){
     const stopped=once(child,'exit')
     if(child.connected)child.disconnect()
     const timer=setTimeout(()=>child.kill(),30000)
     try{await stopped}finally{clearTimeout(timer)}
   }
   fs.rmSync(base,{recursive:true,force:true,maxRetries:3})
 }
}
export async function calibrate(files){
 if(files.length!==5||files.some(f=>!/[.](png|jpg|webp|jpeg)$/i.test(f)||!fs.statSync(f).isFile()||fs.statSync(f).size>16*1024**2)||
    new Set(files.map(f=>digest(fs.readFileSync(f)))).size!==5)throw Error('Choose five distinct images')
 const previous=read()
 save({samples:[],key:previous?.key,referenceHash:previous?.referenceHash,best:previous?.best})
 const samples=[]
 let reference,key
 for(const npu of [false,true,true,false]){
   const {results,key:id,...s}=await trial(files,npu)
   reference??=JSON.stringify(results)
   key??=id
   const match=key===id&&JSON.stringify(results)===reference
   samples.push({...s,match})
   if(!match||!s.portraits)break
 }
 const referenceHash=digest(reference)
 const prior=previous?.key===key&&previous.referenceHash===referenceHash?previous.best:undefined
 const best=samples.length===4&&samples.every(s=>s.match)?bestControl(samples,prior):prior
 const selected=winner(samples,best)
 save({key,referenceHash,best,samples,selected})
 return selected
}
if(import.meta.main){
 try{console.log(await calibrate(process.argv.slice(2))?'NPU':'STANDARD')}
 catch(e){console.error(e.message);process.exitCode=1}
}

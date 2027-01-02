import {readerContext} from './reader-context.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {fork} from 'node:child_process'
import {randomBytes,createHash} from 'node:crypto'

const root=path.dirname(import.meta.dirname)
const hash=v=>createHash('sha256').update(v).digest('hex')
const readerBook=({title,mode,chapter,reader})=>
  'web-'+hash(title.toLowerCase()+'|'+mode+'|'+chapter+(reader||'')).slice(0,32)
const limit=16*1024**2
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const ranges={threadPercent:[1,100],gpuUsagePercent:[1,100],gpuMemoryPercent:[1,100],
 repairMinRamGiB:[2,256],fastMinRamGiB:[2,256],draftMinRamGiB:[2,256],trackingMinRamGiB:[2,256],
 dualTrackingMinRamGiB:[2,256],fastMinVramMiB:[1,131072],draftMinVramMiB:[1,131072],repairMinVramMiB:[1,131072]}
export function options(q){
 const mode=q.get('mode'),title=(q.get('series')||'').normalize('NFKC').trim()
 const lettering=q.get('lettering')||'manga'
 if(!['instant','fast','quality'].includes(mode)||!['manga','classic'].includes(lettering)||
    !title||title.length>120||/[\x00-\x1f]/.test(title))fail(400,'Check the series name and mode.')
 const settings={lettering,instant:mode==='instant',autoEffects:mode!=='instant'&&q.get('effects')!=='off'}
 for(const [key,[a,b]] of Object.entries(ranges)){
   if(!q.has(key))continue
   const n=Number(q.get(key))
   if(!Number.isInteger(n)||n<a||n>b)fail(400,'Check '+key)
   settings[key]=n
 }
 const chapter=q.get('chapter')||''
 if(chapter&&!/^[a-f0-9]{64}$/.test(chapter))fail(400,'Invalid chapter.')
 const reader=q.get('reader')
 if(reader!==null&&!/^[a-f0-9]{32}$/.test(reader))fail(400,'Invalid reader.')
 const archive=q.get('archive')
 const ordinal=q.has('ordinal')?Number(q.get('ordinal')):null
 if(archive!==null&&(!chapter||!/^[a-f0-9]{64}$/.test(archive)))fail(400,'Invalid context.')
 if(ordinal!==null&&(!Number.isFinite(ordinal)||ordinal<0))fail(400,'Invalid chapter number.')
 return {mode,title,settings,chapter,...reader&&{reader},...archive&&{archive,ordinal}}
}

// Native lazy images may become ready out of order. Use the reading
// position only within a single chapter batch, never as a cache key.
export function orderBatch(batch){
 if(batch.every(item=>Number.isSafeInteger(item.position))){
   batch.sort((a,b)=>a.position-b.position)
 }
}

export function readerBatch(job,queue,prefetch,windowSize=2){
 const batch=[job],config=JSON.stringify(job.config)
 const quality=job.config.mode==='quality'
 const limit=quality?5:prefetch&&job.config.reader&&job.config.chapter?(windowSize===4?4:2):1
 while(batch.length<limit&&queue.length&&JSON.stringify(queue[0].config)===config)batch.push(queue.shift())
 orderBatch(batch)
 return batch
}

export function overlays(){
 let base,worker,configuration,stopTimer,busy=false,closed=false,receiving=0
 const jobs=new Map(),queue=[]
 const file=path.join(root,'runtime','reader-history.sqlite')
 let context=fs.existsSync(file)?readerContext(file):null
 const activeChapters=new Map()
 function selectChapter({reader,chapter},book){
   if(!reader||!chapter)return
   const previous=activeChapters.get(reader)
   if(previous?.chapter!==chapter){
     // The queue is serial. No other batch is writing these temporary
     // directories. Other tabs and modes in the current chapter stay intact.
     if(previous)for(const old of previous.books){
       const folder=path.join(base,old)
       if(/^web-[a-f0-9]{32}$/.test(old)&&path.dirname(folder)===base&&old!==book)
         fs.rmSync(folder,{recursive:true,force:true})
     }
     activeChapters.set(reader,{chapter,books:new Set()})
   }
   activeChapters.get(reader).books.add(book)
 }
 function stop(){
   clearTimeout(stopTimer)
   if(worker?.connected)worker.disconnect()
   worker=null
 }
 function finish(job){
   if(job.end)return
   job.end=Date.now()
   job.timer=setTimeout(()=>jobs.delete(job.id),90000).unref()
   job.resolve()
 }
 async function run(){
   if(closed||busy||!queue.length)return
   clearTimeout(stopTimer)
   busy=true
   const job=queue.shift(),{settings,title,mode}=job.config
   // Keep Instant weights resident through chapter turns in the same series.
   // Chapter identity still determines the history folder and page batch.
   const config=JSON.stringify(mode==='instant'?{settings,title,mode}:job.config)
   const preference=mode==='quality'?['settings.json','runtime/portrait-plan.json']
     .map(file=>fs.statSync(path.join(root,file),{throwIfNoEntry:false})?.mtimeMs).join('/'):undefined
   const book=readerBook(job.config)
   const started=Date.now()
   const batch=readerBatch(job,queue,worker?.connected&&worker.prefetchOCR&&config===configuration,worker?.windowSize)

   try{
     if(!base){
       const temp=path.join(root,'runtime','temp')
       fs.mkdirSync(temp,{recursive:true})
       base=fs.mkdtempSync(path.join(temp,'overlay-'))
     }
     const dir=path.join(base,book)
     fs.mkdirSync(dir,{recursive:true})
     const info=path.join(dir,'series.json')
     if(!fs.existsSync(info))fs.writeFileSync(info,JSON.stringify({title}))
     // A cancelled worker can finish its last message before it exits.
     if(worker&&(!worker.connected||config!==configuration||worker.preference!==preference)){
       const old=worker
       const exited=new Promise(r=>old.once('exit',r))
       stop()
       await exited
     }
     for(let i=batch.length-1;i>=0;i--)if(batch[i].cancelled)batch.splice(i,1)
     if(closed||!batch.length)return
     selectChapter(job.config,book)
     if(!worker){
       configuration=config
       const child=fork(path.join(root,'main.mjs'),['--library',base,'--book',book,'--profile',mode==='quality'?'quality':'fast','--no-html'],{
         cwd:root,windowsHide:true,serialization:'advanced',stdio:['ignore','ignore','pipe','ipc'],
         env:{...process.env,RAPHAEL_WAIT_READY:'1',RAPHAEL_OVERLAY:JSON.stringify(settings),RAPHAEL_DESKTOP:''}})
       worker=child
       child.preference=preference
       child.stderr.on('data',()=>{})
       child.once('exit',()=>{if(worker===child)worker=null})
     }
     const child=worker
     fs.mkdirSync(path.join(dir,'input'),{recursive:true})
     const input=batch.map(item=>{
       item.file=path.join(dir,'input',item.id+'.'+item.ext)
       fs.writeFileSync(item.file,item.bytes)
       item.bytes=null
       return item.file
     })
     // A resident Instant worker can cross chapters. Send the sibling folder
     // with each request and only expose layout from the same reader.
     if(mode!=='quality'&&job.config.reader&&job.config.chapter){
       const quality=readerBook({...job.config,mode:'quality'})
       const current=activeChapters.get(job.config.reader)
       if(current?.books.has(quality)){
         input.layoutBook=quality
         input.layoutNpu=current.npuPortraits===true
       }
     }
     if(job.config.archive){
       context??=readerContext(file)
       if(mode==='instant'||mode==='fast'){
         input.references=context.prior(job.config)
       }
       else context.touch(job.config.archive)
       input.spellings=context.spellings(job.config)
       input.ordinal=job.config.ordinal
     }
     await new Promise((resolve,reject)=>{
       const shutdown=()=>complete(Error('Translation stopped. Check laptop setup and available memory.'))
       const timer=setTimeout(()=>child.kill(),180000*batch.length)
       function complete(error){
         clearTimeout(timer)
         child.off('exit',shutdown)
         child.off('error',shutdown)
         child.off('message',page)
         if(error)reject(error)
         else resolve()
       }
       function page(result){
         if(result.ready){
           const current=activeChapters.get(job.config.reader)
           if(mode==='quality'&&current)current.npuPortraits=result.npuPortraits===true
           child.readerReady=true
           child.prefetchOCR=result.prefetchOCR===true
           child.windowSize=result.windowSize
           if(child.connected)child.send(input)
           return
         }
         if(result.done)return complete(batch.every(j=>j.end)?null:Error('Translation incomplete.'))
         if(result.error)return complete(Error('Translation failed. Check image dimensions and installed models.'))
         try{
           const item=batch.find(j=>result.name.startsWith(j.id+'-'))
           if(item.cancelled)return
           if(item.config.archive&&result.evidence)context.record(item.config,result.evidence)
           item.image=result.png
           item.ms=Date.now()-item.start
           item.queued=Math.max(0,started-item.start)
           finish(item)
         }catch(e){complete(e)}
       }
       child.once('exit',shutdown)
       child.once('error',shutdown)
       child.on('message',page)
       // Disconnect only when no other reader still needs this batch.
       for(const item of batch)item.cancelBatch=()=>{
         if(child.connected&&batch.every(entry=>entry.end)&&batch.some(entry=>entry.cancelled))child.disconnect()
       }
       if(child.readerReady)child.send(input)
     })
   }catch(e){
     for(const item of batch)if(!item.end)item.error=e.message.startsWith('Translation')?e.message:'Could not process this image.'
     stop()
   }finally{
     for(const item of batch){
       delete item.cancelBatch
       if(item.file)fs.rmSync(item.file,{force:true})
       if(!item.end)finish(item)
     }
     busy=false
     if(closed)cleanup()
     else if(queue.length)void run()
     else stopTimer=setTimeout(stop,45000).unref()
   }
 }
 function cleanup(){
   context?.close();context=null
   if(base&&path.dirname(base)===path.join(root,'runtime','temp')&&path.basename(base).startsWith('overlay-'))
     fs.rmSync(base,{recursive:true,force:true,maxRetries:3})
 }
 async function route(req,res,url,json){
   const q=url.searchParams
   if(req.method==='GET'&&url.pathname==='/api/overlay/info'){
     const conf=JSON.parse(fs.readFileSync(path.join(root,'settings.json'),'utf8').replace(/^\uFEFF/,''))
     return json(200,{api:1,revisit:true,version:JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version,
       limits:Object.fromEntries(Object.keys(ranges).map(k=>[k,conf[k]??(k.endsWith('Percent')?75:null)]))})
   }
   let job
   if(req.method==='POST'&&url.pathname==='/api/overlay'){
     if(q.has('touch')){
       req.resume()
       if(/^[a-f0-9]{64}$/.test(q.get('touch')))context?.touch(q.get('touch'))
       return json(200,{ok:true})
     }
     if(q.has('cancel')){
       req.resume()
       const stale=jobs.get(q.get('cancel'))
       if(stale){
         const index=queue.indexOf(stale)
         if(index>=0)queue.splice(index,1)
         const unfinished=!stale.end
         stale.cancelled=true
         stale.image=stale.bytes=null
         finish(stale)
         if(unfinished)stale.cancelBatch?.()
         clearTimeout(stale.timer)
         jobs.delete(stale.id)
       }
       return json(200,{ok:true})
     }
     const config=options(q)
     const size=Number(req.headers['content-length'])
     if(!Number.isSafeInteger(size)||size<=0||size>limit)fail(413,'Choose an image up to 16 MiB.')
     if(receiving+jobs.size>=8)fail(429,'The laptop queue is full. Try again shortly.')
     receiving++
     let bytes
     try{const chunks=[];for await(const data of req)chunks.push(data);bytes=Buffer.concat(chunks)}
     finally{receiving--}
     if(closed)fail(503,"Sharing stopped.")
     const head=bytes.subarray(0,12).toString('hex')
     const ext=head.startsWith('89504e470d0a1a0a')?'png':head.startsWith('ffd8ff')?'jpg':/^52494646.{8}57454250/.test(head)?'webp':null
     if(!ext||size!==bytes.length)fail(400,'Choose a JPEG, PNG or WebP page.')
     job={id:randomBytes(16).toString('hex'),start:Date.now(),config,bytes,ext}
     if(q.has('position'))job.position=Number(q.get('position'))
     job.ready=new Promise(r=>job.resolve=r)
     jobs.set(job.id,job);queue.push(job);void run()
     // Acknowledge queue admission before the next browser upload.
     if(q.get('ticket')==='1')return json(202,{id:job.id})
   }else if(req.method==='GET')job=jobs.get(q.get('id'))
   if(!job)fail(404,'Page expired. Translate it again.')
   let timer
   await Promise.race([job.ready,new Promise(r=>timer=setTimeout(r,10000))])
   clearTimeout(timer)
   if(!job.end)return json(202,{id:job.id})
   jobs.delete(job.id);clearTimeout(job.timer)
   if(job.cancelled)return json(200,{cancelled:true})
   if(job.error)fail(500,job.error)
   if(!job.image)return json(200,{empty:true})
   res.writeHead(200,{'Content-Type':'image/png','X-Translation-Ms':String(job.ms),'X-Queue-Ms':String(job.queued)})
   res.end(job.image)
 }
 return {route,close(){closed=true;stop();if(!busy)cleanup()}}
}

import {sendCommand} from './reviewer-input.mjs'
import {gpuWait} from './gpu-usage.mjs'
import {priority} from './hardware.mjs'
import {spawn} from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
const root=path.resolve(import.meta.dirname,'..')
// One process per batch. Only commands generated here reach the CLI.
// Every new page starts from a cleared context, with explicit story hints.
export function resetComplete(output){
 return /(?:^|\n> )Chat history cleared(?:\r?\n){2,}> $/.test(output)
}
export function completedReply(output){
 const end=/\r?\n> Chat history cleared(?:\r?\n){2,}> $/.exec(output)
 if(end)return output.slice(0,end.index).trim()
}
export class ReviewSession{
 constructor(dir,layers,threads,exe='runtime/reviewer/llama-mtmd-cli.exe',device,options={}){
   this.options=options
   this.device=device
   this.exe=exe
   this.dir=dir
   this.layers=layers
   this.threads=threads
 }
 async open(){
   this.exited=false
   this.folder=fs.mkdtempSync(path.join(this.dir,'.vision-'))
   const exe=path.join(root,this.exe)
   const args=['--offline','--no-warmup','-m',path.join(root,'models/Qwen3VL-8B-Instruct-Q4_K_M.gguf'),
     '--mmproj',path.join(root,'models/mmproj-Qwen3VL-8B-Instruct-F16.gguf'),'-ngl',String(this.layers),'-c','6144','--image-max-tokens','1400',
     '-t',String(this.threads),'-tb',String(this.threads),'-b','192','--temp','0','--dry-multiplier','0.8','--dry-allowed-length','6','--dry-penalty-last-n','128','-n',String(this.maxTokens||1550)]
   // The bundled Windows CUDA loader stages weights faster with buffered
   // reads. Keep memory mapping when RAM is tight or weights stay on CPU.
   if(this.layers&&this.options.localCUDA&&os.freemem()>=10*1024**3)
     args.push('--load-mode','none')
   if(!this.layers)args.push('--device','none','--no-mmproj-offload')
   else if(this.device)args.push('--device',this.device)
   const child=this.child=spawn(exe,args,{cwd:this.folder,windowsHide:true,env:{...process.env,LLAMA_CACHE:this.folder,TEMP:this.folder,TMP:this.folder}})
   if(child.pid)priority(child.pid)
   this.closed=new Promise(resolve=>child.once('close',code=>{
     this.exited=true
     this.pending?.reject(Error('Visual process exited '+code))
     resolve()
   }))
   child.once('error',e=>this.pending?.reject(e))
   child.stdin.on('error',e=>this.pending?.reject(e))
   child.stderr.setEncoding('utf8')
   child.stderr.on('data',s=>{this.log=((this.log||'')+s).slice(-2000)})
   child.stdout.setEncoding('utf8')
   child.stdout.on('data',s=>{
     const job=this.pending
     if(!job)return
     job.out+=s
     if(job.out.length>100000)job.reject(Error('Visual response too long'))
     if(job.translate){
       const answer=completedReply(job.out)
       if(answer!==undefined)job.resolve(answer)
       return
     }
     if(job.reset){
       if(resetComplete(job.out)){
         if(!job.out.startsWith('Chat history cleared')){
           this.discarded=(this.discarded||0)+1
           console.warn('Discarded trailing model text before the confirmed history reset.')
         }
         job.resolve('Chat history cleared')
       }
       return
     }
     if(/(?:^|\n)> $/.test(job.out))job.resolve(job.out.slice(0,-2).trim())
   })
   await this.request()
 }
 async request(command,translate=false){
   if(this.exited||this.pending)throw Error('Visual process unavailable')
   let timer
   try{
     return await new Promise((resolve,reject)=>{
       timer=setTimeout(()=>reject(Error('Visual process ETIMEDOUT')),command==='/clear'?30000:120000)
       this.pending={resolve,reject,out:'',reset:command==='/clear',translate}
       if(command)sendCommand(this.child.stdin,command+(translate?'\n/clear\n':'\n'),reject)
     })
   }finally{clearTimeout(timer);this.pending=null}
 }
 async infer(image,prompt){
   try{return await this.turn(image,prompt)}
   catch(error){
     // An early clean exit is not an answer. Retry once with a new process
     // and keep it open so the following page avoids another model load.
     if(!this.exited||!/^Visual process (exited 0|unavailable)$/.test(error.message))throw error
     console.warn('Visual process ended before its reply. Reopening and replaying the current image.')
     this.restarts=(this.restarts||0)+1
     await this.close()
     return this.turn(image,prompt)
   }
 }
 async turn(image,prompt){
   if(!this.child){
     try{await this.open()}catch(error){
       if(!this.layers)throw error
       await this.close()
       this.layers=0
       console.warn('Visual review switched to CPU after GPU startup failed.')
       await this.open()
     }
   }
   else if(!this.cleared){
     const result=await this.request('/clear')
     if(result!=='Chat history cleared')throw Error('History reset failed: '+JSON.stringify(result.slice(0,100)))
   }
   const delay=this.layers&&gpuWait(this.options.gpuName,this.options.gpuUsagePercent)
   if(delay)await delay
   this.cleared=false
   fs.writeFileSync(path.join(this.folder,'page.jpg'),image)
   let loaded=await this.request('/image page.jpg')
   if(loaded!=='page.jpg image loaded'){
     console.warn('Unexpected image acknowledgement. Clearing history and reloading the same image.')
     this.reloads=(this.reloads||0)+1
     if(await this.request('/clear')!=='Chat history cleared')throw Error('History reset failed after image error')
     loaded=await this.request('/image page.jpg')
   }
   if(loaded!=='page.jpg image loaded')throw Error('Page load failed '+JSON.stringify(loaded.slice(0,120)))
   const line=prompt.replace(/[\r\n\u2028\u2029]+/g,' ').trim()
   if(!line||line.startsWith('/')||line.endsWith('\\'))throw Error('Invalid visual prompt')
   const answer=await this.request(line,true)
   this.cleared=true
   return answer
 }
 async close(){
   if(this.child&&!this.exited){
     this.child.stdin.end('/exit\n')
     const timer=setTimeout(()=>this.child.kill(),3000)
     await this.closed
     clearTimeout(timer)
   }
   this.child=null
   if(this.folder){fs.rmSync(this.folder,{recursive:true,force:true});this.folder=null}
 }
}

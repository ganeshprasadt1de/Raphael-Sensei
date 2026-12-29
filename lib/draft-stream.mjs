import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import os from 'node:os'
export function streamBudget(opts,free,ram=os.freemem(),cores=os.availableParallelism()){
 const spare=(opts.threadBudget??Math.min(12,Math.floor(cores/2)))-(opts.threads||4)
 if(!opts.localCUDA||opts.overlapDraft===false||opts.overlapRepair===false||opts.gpu==='cpu'||spare<(opts.repairThreads||opts.threads||4)||
    free<(opts.draftMinVramMiB??12000)||ram<(opts.draftMinRamGiB??8)*1024**3||spare<4)return 0
 return Math.min(spare,opts.ocrThreads||opts.threads||4)
}
export async function* readDrafts(source){
 const lines=createInterface({input:source,crlfDelay:Infinity})
 for await(const line of lines){
   if(line==='done')return
   yield JSON.parse(line)
 }
 throw Error('Draft input closed before completion')
}
export function draftStream(script,file){
 const child=spawn(process.execPath,[script,file,'stream'],{stdio:['pipe','inherit','inherit'],windowsHide:true})
 let error,closed=false
 const done=new Promise(resolve=>{
   child.once('error',e=>{error=e})
   child.stdin.on('error',e=>{error=e})
   child.once('close',code=>{closed=true;resolve(code)})
 })
 return {
   push(item){
     if(!closed&&!error)child.stdin.write(JSON.stringify(item)+'\n')
   },
   async finish(){
     if(!closed&&!error)child.stdin.end('done\n')
     const code=await done
     if(error||code!==0)throw error||Error('Concurrent translation exited '+code)
   },
   async stop(){
     if(!closed)child.kill()
     await done
   }
 }
}

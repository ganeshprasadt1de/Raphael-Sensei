import {fork} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const file=fileURLToPath(new URL('./repair-child.mjs',import.meta.url))
// A native run blocks its own event loop. Keep it off the process that
// reads the reviewer's stdout. Transfer one full resolution tile at a time.
export class RepairProcess{
 constructor(vision){
   this.vision=vision
   const c=this.child=fork(file,[],{windowsHide:true,execArgv:[],serialization:'advanced',stdio:['ignore','inherit','inherit','ipc']})
   this.done=new Promise(resolve=>{
     // Windows may report exit without close after an IPC disconnect.
     const finish=()=>{this.pending?.reject(Error('Repair worker closed'));resolve()}
     c.once('exit',finish)
     c.once('close',finish)
     c.once('error',()=>{if(!c.pid)finish()})
   })
   c.on('error',e=>this.pending?.reject(e))
   c.on('message',m=>{if(m.error)this.pending?.reject(Error(m.error));else this.pending?.resolve(m)})
 }
 warm(){
   // Send only the load command. Tiles wait for its own acknowledgement.
   this.loading??=this.send().then(reply=>reply.ready===true,()=>false)
 }
 async send(image,mask){
   if(this.pending||!this.child.connected)throw Error('Repair worker unavailable')
   const {dir,opts:{threads,repairThreads}}=this.vision
   let timer
   try{
     return await new Promise((resolve,reject)=>{
       timer=setTimeout(()=>reject(Error('Artwork repair timeout')),90000)
       this.pending={resolve,reject}
       this.child.send({dir,threads,repairThreads,image:image?.data,mask:mask?.data},e=>{if(e)reject(e)})
     })
   }finally{clearTimeout(timer);this.pending=null}
 }
 async run({image,mask}){
   if(this.loading&&!await this.loading)throw Error('Repair startup failed')
   const {pixels,backend}=await this.send(image,mask)
   if(!(pixels instanceof Float32Array)||pixels.length!==3*512*512)throw Error('Invalid repair result')
   this.vision.backends['lama-manga']=backend
   return {output:{data:pixels,dispose(){}}}
 }
 async close(){
   if(this.child.connected)this.child.disconnect()
   const timer=setTimeout(()=>this.child.kill(),3000)
   try{await this.done}finally{clearTimeout(timer)}
 }
}
// A new effect can invalidate a page while the next page is already
// painting. Serialize requests, including fallback, on this vision instance.
export function tile(vision,feeds){
 const task=(vision.repairQueue||Promise.resolve()).then(()=>paint(vision,feeds))
 vision.repairQueue=task.then(()=>{},()=>{})
 return task
}
async function paint(vision,feeds){
 if(vision.parallelPaint){
   try{
     vision.process??=new RepairProcess(vision)
     return await vision.process.run(feeds)
   }catch(e){
     console.warn('Repair child failed. Retrying locally.',e.message)
     vision.parallelPaint=false
     await vision.process?.close()
     vision.process=null
   }
 }
 return vision.run('lama-manga',feeds)
}

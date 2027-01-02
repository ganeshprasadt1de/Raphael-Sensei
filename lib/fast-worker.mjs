import './offline.mjs'
import {fork} from 'node:child_process'
import {priority} from './hardware.mjs'
import {Translator} from './translator.mjs'

// ONNX inference can block the main JS thread. Keep token generation
// on a separate event loop with one outstanding page and one model.
export class FastWorker{
  constructor(local,reader=false){
    this.reader=reader
    this.local=local
    const child=this.child=fork(new URL(import.meta.url),[],{
      windowsHide:true,execArgv:[],serialization:'advanced',
      stdio:['ignore','inherit','inherit','ipc']
    })
    this.done=new Promise(resolve=>{
      const end=()=>{
        this.pending?.reject(Error('Draft worker stopped'))
        resolve()
      }
      child.once('exit',end)
      child.once('close',end)
      child.on('error',e=>{this.pending?.reject(e);if(!child.pid)end()})
    })
    child.on('message',m=>m.error?this.pending?.reject(Error(m.error)):this.pending?.resolve(m))
    this.ready=this.call({dir:local.dir,opts:local.opts}).catch(error=>({error}))
  }
  async call(message){
    if(!this.child?.connected||this.pending)throw Error('Draft worker unavailable')
    let timer
    try{
      return await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(Error('Draft worker timed out')),180000)
        this.pending={resolve,reject}
        this.child.send(message,e=>{if(e)reject(e)})
      })
    }finally{clearTimeout(timer);this.pending=null}
  }
  async resetChapter(){
    const {error}=await this.ready
    if(error)throw error
    await this.call({reset:true})
  }
  async translate(blocks,...context){
    if(this.child){
      try{
        const {error}=await this.ready
        if(error)throw error
        const result=await this.call({blocks,context})
        if(result.blocks.length!==blocks.length)throw Error('Incomplete draft')
        this.info=result.info
        blocks.splice(0,blocks.length,...result.blocks)
        return
      }catch(e){
        if(this.reader)throw e
        console.warn('Retrying translation locally.',e.message)
        await this.stop()
      }
    }
    await this.local.translate(blocks,...context)
    this.info=this.local.info
  }
  async stop(){
    const child=this.child
    if(!child)return
    this.child=null
    if(child.connected)child.disconnect()
    const timer=setTimeout(()=>child.kill(),3000)
    try{await this.done}finally{clearTimeout(timer)}
  }
  async close(){await this.stop();await this.local.close()}
}

if(import.meta.main&&process.send){
  priority()
  let tx
  process.on('message',async ({dir,opts,blocks,context,reset})=>{
    try{
      if(dir){
        tx=new Translator(dir,opts)
        await tx.open()
      }else if(reset)await tx.resetChapter()
      else await tx.translate(blocks,...context)
      if(process.connected)process.send({blocks,info:tx.info},()=>{})
    }catch(e){
      if(process.connected)process.send({error:e.message},()=>{})
    }
  })
  process.once('disconnect',async()=>{await tx?.close()})
}

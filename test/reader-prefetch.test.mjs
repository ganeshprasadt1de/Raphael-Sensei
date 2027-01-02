import test from 'node:test'
import assert from 'node:assert/strict'
import {readerBatch} from '../lib/overlay.mjs'
import {Translator} from '../lib/translator.mjs'
import {FastWorker} from '../lib/fast-worker.mjs'

test('switching chapters clears text and cached completions while retaining weights',async()=>{
 const model=new Translator('.')
 let cleared=0
 model.seq={clearHistory:async()=>{cleared++}}
 model.previous=['previous line']
 model.responses.set('old','response')
 const weights=model.model={}
 const worker=Object.create(FastWorker.prototype)
 worker.ready=Promise.resolve({})
 worker.call=async msg=>{
   assert.deepEqual(msg,{reset:true})
   await model.resetChapter()
 }
 await worker.resetChapter()
 assert.equal(cleared,1)
 assert.deepEqual(model.previous,[])
 assert.equal(model.responses.size,0)
 assert.equal(model.model,weights)
})

test('a reader worker error surfaces without a second translation',async()=>{
 const worker=Object.create(FastWorker.prototype)
 worker.reader=true
 worker.child={}
 worker.ready=Promise.resolve({error:Error('model unavailable')})
 await assert.rejects(worker.translate([]),/model unavailable/)
})

for(const mode of ['instant','fast'])test(mode+' overlaps only queued pages from the same reader and chapter',()=>{
 const config={mode,reader:'r',chapter:'c',settings:{instant:mode==='instant'}}
 const item=(position,change)=>({position,config:{...config,...change}})
 const first=item(3),second=item(2),last=item(4),queue=[second,last]
 assert.deepEqual(readerBatch(first,queue,false),[first])
 assert.deepEqual(readerBatch(first,queue,true),[second,first])
 assert.deepEqual(queue,[last])
 const end=item(6),long=[second,last,item(5),end]
 assert.deepEqual(readerBatch(first,long,true,4).map(x=>x.position),[2,3,4,5])
 assert.deepEqual(long,[end])
 const other=item(5,{chapter:'next'})
 const crossing=[last,other]
 assert.deepEqual(readerBatch(first,crossing,true,4),[first,last])
 assert.deepEqual(crossing,[other])
 for(const change of [{reader:'other'},{chapter:'next'},{settings:{}},{mode:'quality'},{archive:'b'}]){
   const waiting=[item(4,change),last]
   assert.deepEqual(readerBatch(first,waiting,true),[first])
   assert.equal(waiting.length,2)
 }
 assert.deepEqual(readerBatch(first,[],true),[first])
 const unknown=item(4,{reader:undefined})
 assert.deepEqual(readerBatch(unknown,[unknown],true),[unknown])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {png} from '../lib/png.mjs'
import {Translator} from '../lib/translator.mjs'
import {splitDecoder,singleTile} from '../lib/incremental.mjs'
import {Vision} from '../lib/vision.mjs'
import {Tensor} from 'onnxruntime-node'

test('Unrecognized model files use the standard loader',()=>{
 const bytes=Buffer.from('other model')
 assert.equal(splitDecoder(bytes),undefined)
 assert.equal(singleTile(bytes),undefined)
})
test('Concurrent compression preserves every PNG byte',async()=>{
 const images=['white','#ff3344','#44556677'].map(color=>{
   const c=createCanvas(41,32),g=c.getContext('2d')
   g.fillStyle=color;g.fillRect(0,0,c.width,c.height)
   return c
 })
 const out=await Promise.all(images.map(c=>png(c,true)))
 out.forEach((v,i)=>assert.deepEqual(v,png(images[i])))
})
test('Translation reuse requires an exact prompt, limit and schema and ends on close',async()=>{
 const t=new Translator('unused')
 let n=0
 t.model={tokenize:()=>[1]}
 t.grammars.set(1,{})
 t.gen={generateCompletion:async()=>['bad','["Hello"]','["Other"]','["Next"]','OK'][n++]}
 assert.equal(await t.ask('a',12,1),'bad')
 assert.equal(await t.ask('a',12,1),'["Hello"]')
 assert.equal(await t.ask('a',12,1),'["Hello"]')
 assert.equal(await t.ask('b',12,1),'["Other"]')
 assert.equal(await t.ask('b',14,1),'["Next"]')
 assert.equal(await t.ask('b',14),'OK')
 await t.close()
 assert.equal(t.responses.size,0)
})
test('Incremental OCR preserves row identity as lines finish out of order',async()=>{
 const vision=Object.create(Vision.prototype),batch=[{},{},{}]
 vision.vocab=['','','','','犬','猫']
 const decoder={begin:async()=>async(alive,k)=>{
   const rows=[[0,1,2],[0,2],[2]][k-1]
   assert.deepEqual(alive.map(x=>x.i),rows)
   const logits=new Float32Array(rows.length*6)
   rows.forEach((i,j)=>logits[j*6+[[4,3,5],[3,4],[3]][k-1][j]]=24)
   return new Tensor('float32',logits,[rows.length,1,6])
 }}
 await vision.decode(batch,null,decoder)
 assert.deepEqual(batch.map(b=>b.jp),['犬','','猫犬'])
})
import {preferNumbered} from '../lib/review.mjs'

test('Crowded dialogue can request exact IDs without weakening credit and speaker handling',()=>{
 const lines=[
  {jp:'ここに来て',en:'Come here.',ocrScore:.99},
  {jp:'はい',en:'Yes.',ocrScore:.99},
  {jp:'本当?',en:'Really?',ocrScore:.88}
 ]
 assert.equal(preferNumbered(lines,14),true)
 assert.equal(preferNumbered(lines,3),false)
 assert.equal(preferNumbered(lines.slice(0,2),18),false)
 for(const extra of [{speaker:'Reader'},{margin:true},{corrected:true},{approved:true},{jp:'作画　田中'},{jp:'第十二話'}]){
   assert.equal(preferNumbered([{...lines[0],...extra},...lines.slice(1)],14),false)
 }
 assert.equal(preferNumbered(lines.map(b=>({...b,ocrScore:1})),14),false)
})
import {InferenceSession} from 'onnxruntime-node'
import {incremental} from '../lib/incremental.mjs'
import fs from 'node:fs'

const decoderFile=new URL('../models/decoder_model.onnx',import.meta.url)
test('Installed OCR export matches full attention after multiple batch reductions',
 {skip:!fs.existsSync(decoderFile)},async t=>{
  const opts={intraOpNumThreads:2,executionProviders:['cpu']}
  const bytes=fs.readFileSync(decoderFile)
  const full=await InferenceSession.create(bytes,opts)
  t.after(()=>full.release())
  const fast=await incremental(bytes,opts)
  assert.ok(fast)
  t.after(()=>fast.release())
  const stride=197*768
  const states=Float32Array.from({length:4*stride},(_,i)=>Math.sin(i*.037))
  const state=new Tensor('float32',states,[4,197,768])
  const next=await fast.begin(state,4)
  state.dispose()
  const rows=Array.from({length:4},(_,i)=>({i,t:[2]}))
  for(let k=1;k<=12;k++){
    const alive=rows.filter(({i})=>k<=[5,2,12,8][i])
    const selected=new Float32Array(stride*alive.length)
    alive.forEach(({i},j)=>selected.set(states.subarray(i*stride,(i+1)*stride),j*stride))
    const ids=new Tensor('int64',BigInt64Array.from(alive.flatMap(x=>x.t),BigInt),[alive.length,k])
    const hidden=new Tensor('float32',selected,[alive.length,197,768])
    const {logits}=await full.run({input_ids:ids,encoder_hidden_states:hidden})
    const out=await next(alive,k)
    for(const [i,row] of alive.entries()){
      const offset=((i+1)*k-1)*6144
      const a=logits.data.subarray(offset,offset+6144),b=out.data.subarray(i*6144,(i+1)*6144)
      const best=a.indexOf(Math.max(...a))
      assert.equal(b.indexOf(Math.max(...b)),best)
      for(let j=0;j<a.length;j++)assert.ok(Math.abs(a[j]-b[j])<.001)
      row.t.push(best)
    }
    for(const tensor of [out,logits,hidden,ids])tensor.dispose()
  }
})
import {draftAllocation,trackingWorkers} from '../lib/review-work.mjs'
test('Tracking and GPU drafting preserve the OCR reservation and total thread budget',()=>{
 for(let cores=1;cores<=128;cores++){
  const total=Math.max(1,Math.floor(cores*.75))
  const shared=Math.max(1,Math.floor(total/3)),budget=total-shared
  for(const running of [0,4,8,12]){
   if(budget<4||running>budget)continue
   const workers=shared>=4?trackingWorkers(budget,16*1024**3,18,running):0
   const plan=draftAllocation(budget,shared,workers,running)
   assert.ok(plan.ocr>=Math.max(4,running))
   assert.ok(plan.draft>=Math.min(4,shared))
   assert.ok(!workers||plan.tracking>=4)
   assert.equal(plan.ocr+plan.draft+workers*plan.tracking,total)
  }
 }
})
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

test('Draft worker reuses identical prompts across scheduling changes and respects new context',
 {skip:!fs.existsSync(new URL('../models/Index-Translate-2B.Q5_K_M.gguf',import.meta.url))},t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'draft-scheduling-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 fs.mkdirSync(path.join(dir,'job'))
 const job=path.join(dir,'job','batch.json')
 function run(threads,trackingThreads,notes){
   const item={blocks:[{jp:'空',approved:'Sky'}],scene:{history:[],notes}}
   fs.writeFileSync(job,JSON.stringify({items:[item],opts:{profile:'fast',threads,trackingThreads},glossary:{},modelDir:'models'}))
   execFileSync(process.execPath,[fileURLToPath(new URL('../lib/draft.mjs',import.meta.url)),job],{windowsHide:true,timeout:15000})
   const result=JSON.parse(fs.readFileSync(job)).items[0]
   assert.equal(result.blocks[0].en,'Sky')
   return !!result.cached
 }
 assert.equal(run(6,4,'outside'),false)
 assert.equal(run(4,5,'outside'),true)
 assert.equal(run(4,5,'inside'),false)
})

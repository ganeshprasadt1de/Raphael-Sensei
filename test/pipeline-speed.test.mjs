import test from 'node:test'
import assert from 'node:assert/strict'
import {trackingWorkers,cropReader} from '../lib/review-work.mjs'
import {captions} from '../lib/captions.mjs'
import {createCanvas} from '@napi-rs/canvas'

test('Tracking leaves room for OCR on smaller machines',()=>{
  const gb=1024**3
  for(let spare=0;spare<=32;spare++)for(const active of [0,4,8,12]){
    const count=trackingWorkers(spare,16*gb,18,active)
    if(count)assert.ok(spare-4*count>=Math.max(4,active))
    assert.ok(count<=2)
  }
  assert.equal(trackingWorkers(12,16*gb,18),2)
  assert.equal(trackingWorkers(12,10*gb,18),1)
  assert.equal(trackingWorkers(12,8*gb,18),0)
  assert.equal(trackingWorkers(12,16*gb,4),1)
})
test('Crop reuse requires identical image bytes and instructions',async()=>{
  let calls=0
  const wrapper=cropReader({infer:async()=>String(++calls),close(){}},{calls:0,reused:0})
  assert.equal(await wrapper.infer(Buffer.from([1]),'sound'),'1')
  assert.equal(await wrapper.infer(Buffer.from([1]),'sound'),'1')
  assert.equal(await wrapper.infer(Buffer.from([2]),'sound'),'2')
  assert.equal(await wrapper.infer(Buffer.from([2]),'proof'),'3')
  wrapper.close()
  assert.equal(await wrapper.infer(Buffer.from([2]),'proof'),'4')
})
test('Impossible caption retains location warning and uses no reviewer',async()=>{
  const b={x:5,y:5,w:25,h:20,extra:true,on:false,ocrScore:.5,jp:'…',effectViews:[{raw:'NONE'}],flags:[]}
  const cropStats={skipped:0}
  let calls=0
  await captions(createCanvas(100,100),[b],{},'id',{autoEffects:true,session:{infer(){calls++}},cropStats})
  assert.equal(calls,0)
  assert.equal(b.on,false)
  assert.ok(b.flags.includes('Unconfirmed effect location'))
  assert.equal(cropStats.skipped,1)
})

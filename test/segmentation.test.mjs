import test from 'node:test'
import assert from 'node:assert/strict'
import {Vision} from '../lib/vision.mjs'
import {columnSplit,verticalEffects} from '../lib/regions.mjs'
import {effects} from '../lib/effects.mjs'
test('Disabling automatic sounds protects effects in both detection paths and preserves approved text',()=>{
 const blocks=[{extra:true,jp:'ピッ'},{sound:true,literal:'THUD'},{banner:true},{margin:true},{extra:true,approved:'CLICK'},{extra:true,corrected:true},{}]
 for(const b of blocks)Object.assign(b,{on:true,en:'TEXT'})
 effects(blocks,{},{autoEffects:false})
 assert.deepEqual(blocks.map(b=>b.on),[false,false,true,true,true,true,true])
 assert.deepEqual(blocks.map(b=>b.en),['','','TEXT','TEXT','TEXT','TEXT','TEXT'])
})
test('A natural stop after repeated tokens is complete. A continuing loop is truncated.',async()=>{
 const v=Object.create(Vision.prototype)
 v.vocab=['','', '', '', '春','風','雨','雪']
 for(const stop of [3,4]){
   const b={}
   const decoder={begin:async()=>async(_,k)=>{
     const data=new Float32Array(8)
     data[k<11?4+(k%4):stop]=20
     return {data,dims:[1,1,8],dispose(){}}
   }}
   await v.decode([b],{},decoder)
   assert.equal(Boolean(b.truncated),stop!==3)
   assert.equal(b.jp.length,10)
 }
})
test('Aligned paragraph columns stay together while offset lobes separate',()=>{
 const b={x:0,y:0,w:120,h:240}
 const D={seg:new Float32Array(1024**2),s:1,ox:0,oy:0}
 for(let y=0;y<240;y++)for(let x=0;x<120;x++)if(x<35||x>=43&&x<77||x>=85)D.seg[y*1024+x]=1
 assert.equal(columnSplit(b,D).length,1)
 assert.equal(columnSplit(b,D,true).length,2)
 D.seg.fill(0)
 for(let y=0;y<240;y++)for(let x=0;x<120;x++)if(x<22&&y>=85||x>=60&&y<180)D.seg[y*1024+x]=1
 const parts=columnSplit(b,D)
 assert.equal(parts.length,2)
 assert.ok(parts[0].x>parts[1].x&&parts[0].y<parts[1].y)
})
test('Grouped sounds keep their islands and cannot cross a dialogue glyph',()=>{
 const parts=[0,1,2].map(i=>({x:100+i*4,y:50*i,w:22,h:40,extra:true}))
 const page={width:800,height:1200}
 assert.equal(verticalEffects(parts,page)[0].islands.length,3)
 assert.equal(verticalEffects([...parts,{x:105,y:52,w:20,h:30}],page).length,4)
})
import {displayCaption} from '../lib/recover-text.mjs'
import {updateLayout} from '../lib/compose.mjs'
test('Caption evidence distinguishes display phrases from tiny notes and sounds',()=>{
 const page={width:1000,height:1400}
 const b={extra:true,ocrScore:.98,w:142,h:160,jp:'消えた少年'}
 assert.ok(displayCaption(b,page))
 for(const change of [{jp:'ドドドドド'},{truncated:true},{w:16},{ocrScore:.65},{verticalParts:3}]){
   assert.ok(!displayCaption({...b,...change},page))
 }
})
test('Repair padding cannot widen a vertical sound column',()=>{
 const b={extra:true,on:true,inkBox:{x:1,y:1,w:150,h:260},effectColumn:{x:40,y:20,w:30,h:220}}
 updateLayout([b])
 assert.equal(b.box.x,55)
 assert.equal(b.box.h,30)
 assert.equal(b.angle,90)
})
import {Translator} from '../lib/translator.mjs'
import {applyReview} from '../lib/review.mjs'
test('Disputed OCR numbers never enter a draft as facts',async()=>{
 for(const profile of ['fast','quality']){
  const tx=new Translator('',{profile})
  tx.ask=async()=>assert.fail('Unconfirmed number was sent to translation')
  const b={jp:'約120日',disputedNumbers:true,ocrScore:.73}
  await tx.translate([b])
  assert.equal(b.on,false)
  assert.ok(b.flags.includes('Conflicting numeric OCR'))
 }
})
test('Visual agreement permits lettering only when the confirmed numbers survive',()=>{
 const b={jp:'あと30日',confirmedReading:true,flags:[],en:'',on:false}
 applyReview({lines:[[1,'?','Only 3 days left.']]},[b])
 assert.equal(b.on,false)
 applyReview({lines:[[1,'?','Only 30 days left.']]},[b])
 assert.equal(b.on,true)
 assert.equal(b.en,'Only 30 days left.')
})

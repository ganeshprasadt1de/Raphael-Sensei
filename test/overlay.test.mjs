import test from 'node:test'
import assert from 'node:assert/strict'
import {options} from '../lib/overlay.mjs'
import {classifyColumns} from '../lib/reading-consensus.mjs'
import {updateLayout} from '../lib/compose.mjs'

test('browser jobs keep resource choices separate from desktop settings',()=>{
 const parse=q=>options(new URLSearchParams('series=Library&'+q))
 assert.equal(parse('mode=instant&effects=on').settings.autoEffects,false)
 for(const mode of ['fast','quality']){
   assert.equal(parse('mode='+mode+'&effects=off').settings.autoEffects,false)
   assert.equal(parse('mode='+mode+'&gpuMemoryPercent=95').settings.gpuMemoryPercent,95)
   assert.equal(parse('mode='+mode).settings.gpuMemoryPercent,undefined)
   assert.equal(parse('mode='+mode+'&book=x').settings.book,undefined)
 }
 for(const q of ['mode=instant&threadPercent=0','mode=quality&gpuUsagePercent=101','mode=other'])
   assert.throws(()=>parse(q),{status:400})
})
test('vertical narration on artwork stays upright in English',()=>{
 const b={extra:true,ocrScore:.96,x:50,y:0,w:60,h:410,jp:'長い旅の始まりです',en:'A long journey begins.',on:true,method:'LaMa'}
 classifyColumns([b])
 updateLayout([b])
 assert.equal(b.extra,false)
 assert.equal(b.angle,0)
 assert.ok(b.box.h>b.box.w)
})

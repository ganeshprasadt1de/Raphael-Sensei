import test from 'node:test'
import assert from 'node:assert/strict'
import {guardReviewOrder} from '../lib/continuity.mjs'
function pair(){
 const tail='the train will leave without us.'
 const proposal='I think '+tail
 return [{on:true,index:0,jp:'このままでは…',draft:'At this rate…',en:proposal,proposal,flags:[]},
 {on:true,index:1,jp:'電車が出てしまう',en:tail,draft:tail,proposal:tail,flags:[]}]
}
test('a reviewer completing a paused line must not repeat the following unchanged clause',()=>{
 const b=pair()
 guardReviewOrder(b)
 assert.deepEqual(b.map(x=>x.en),b.map(x=>x.draft))
 assert.ok(b[0].flags.length)
})
test('keep corrections, required terms, different replies and intentional repetitions',()=>{
 for(const patch of [{literal:true},{corrected:true},{approved:true},{draft:'I thought the train will leave without us.'},{jp:'同じ文です。'},{jp:'電車が出てしまう'}]){
 const b=pair();Object.assign(b[0],patch);guardReviewOrder(b);assert.equal(b[0].en,b[0].proposal)
 }
 const b=pair();guardReviewOrder(b,new Set(),{'この':'train'});assert.equal(b[0].en,b[0].proposal)
 const c=pair();c[1].en='A different reply.';guardReviewOrder(c);assert.equal(c[0].en,c[0].proposal)
})

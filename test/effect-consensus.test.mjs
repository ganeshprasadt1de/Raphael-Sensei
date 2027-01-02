import test from 'node:test'
import assert from 'node:assert/strict'
import {effectConsensus,needsEffectCrop} from '../lib/effect-review.mjs'

const dictionary={どん:'BOOM',doubleImpact:'THUMP THUMP',ぱっ:'FLASH',ぱ:'FLASH'}
test('preserve repeated impacts, spelling variants and independent vetoes',()=>{
 assert.equal(effectConsensus(['どん','doubleImpact','doubleImpact'],dictionary).word,'doubleImpact')
 assert.equal(effectConsensus(['ぱっ','ぱ'],dictionary).word,'ぱっ')
 assert.equal(needsEffectCrop(['unknown','unknown','ぱ'],dictionary),false)
 assert.equal(needsEffectCrop(['unknown','ぱ','どん'],dictionary),false)
 assert.equal(needsEffectCrop(['unknown','どん','どん','doubleImpact'],dictionary),true)
 assert.equal(needsEffectCrop(['ぱ','other','other'],dictionary),true)
})

test('every skipped crop leaves the vote unchanged for every allowed answer',()=>{
 const values=[undefined,'a','b',...Object.keys(dictionary)]
 for(let i=0;i<values.length**5;i++){
   const votes=Array.from({length:5},(_,k)=>values[Math.floor(i/values.length**k)%values.length])
   if(needsEffectCrop(votes,dictionary))continue
   const initial=effectConsensus(votes,dictionary).word
   for(const key of new Set(votes)){
     if(dictionary[key])assert.equal(effectConsensus([...votes,key],dictionary).word,initial)
   }
 }
})

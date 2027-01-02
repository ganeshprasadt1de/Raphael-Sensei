import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frames} from '../lib/reviewer-input.mjs'
test('the Windows reader sees complete characters across all boundaries',()=>{
 for(const line of ['Hello world','a'.repeat(2046)+'東京','あ'.repeat(1400)+' English','b'.repeat(2047)+'🐱','あ'.repeat(600)+'海'.repeat(700)+'☀️'.repeat(100)]){
   let text=''
   for(const part of frames(line)){
   const b=Buffer.from(part)
   for(let i=0;i<b.length;i+=2048)text+=new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(i,i+2048))
   }
   assert.equal(text.trim(),line)
 }
})
import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createCanvas} from '@napi-rs/canvas'

test('printed text in the local crop rules out an effect before wider views',async()=>{
 const hook=registerHooks({load(url,ctx,next){
   if(url.endsWith('/lib/focus.mjs'))return {format:'module',shortCircuit:true,
     source:'export async function focusRead(page,story,id,opts,prompt){return {raw:await opts.session.infer(page,prompt)}}'}
   return next(url,ctx)
 }})
 try{
   const {captions}=await import('../lib/captions.mjs')
   for(const first of ['窓口|NONE','NONE']){
     const b={x:5,y:5,w:25,h:20,extra:true,on:false,ocrScore:.9,jp:'…',flags:[]}
     let calls=0
     const session={infer(){return [first,'どん|BOOM','どん'][calls++]},close(){}}
     await captions(createCanvas(100,100),[b],{},'id',{autoEffects:true,session})
     assert.equal(calls,first==='NONE'?3:1)
     assert.equal(b.on,first==='NONE')
     if(!b.on)assert.ok(b.flags.includes('Unconfirmed effect location'))
   }
 }finally{hook.deregister()}
})

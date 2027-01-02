import test from 'node:test'
import assert from 'node:assert/strict'
import {ReviewSession} from '../lib/session.mjs'
test('a clean early exit replays exactly the current request once',async()=>{
 const session=new ReviewSession('.',0,1),seen=[]
 session.turn=async (image,prompt)=>{
   seen.push([image,prompt])
   if(seen.length===1){session.exited=true;throw Error('Visual process exited 0')}
   return 'ok'
 }
 assert.equal(await session.infer('image','query'),'ok')
 assert.deepEqual(seen,[['image','query'],['image','query']])
 assert.equal(session.restarts,1)
})
test('a broken reviewer cannot restart without a bound',async()=>{
 const session=new ReviewSession('.',0,1)
 let attempts=0
 session.turn=async()=>{attempts++;session.exited=true;throw Error('Visual process exited 0')}
 await assert.rejects(session.infer('image','query'),/exited 0/)
 assert.equal(attempts,2)
})

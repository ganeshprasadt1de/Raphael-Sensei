import test from 'node:test'
import assert from 'node:assert/strict'
import {separateColumns} from '../lib/spacing.mjs'
const pair=()=>[{on:true,x:10,w:60,box:{x:68,y:100,w:60,h:130}},{on:true,x:106,w:60,box:{x:123,y:100,w:70,h:130}}]
test('expanded adjacent columns retreat on white and preserve their size',()=>{
 const [a,b]=pair()
 separateColumns([a,b],300,200,new Uint8Array(300*200*4).fill(255))
 assert.equal(a.box.w,60)
 assert.equal(b.box.w,70)
 assert.ok(a.box.x+30+4<=b.box.x-35)
})
test('columns shrink inside their original bounds over art',()=>{
 const [a,b]=pair()
 separateColumns([a,b],300,200,new Uint8Array(300*200*4))
 assert.equal(a.box.x-a.box.w/2,38)
 assert.equal(b.box.x+b.box.w/2,158)
 assert.ok(a.box.x+a.box.w/2+4<=b.box.x-b.box.w/2)
})
test('manual placement is respected',()=>{
 const blocks=pair()
 blocks[1].layout=true
 const before=structuredClone(blocks)
 separateColumns(blocks,300,200)
 assert.deepEqual(blocks,before)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {applyReview} from '../lib/review.mjs'
import {paperInk} from '../lib/cleanup.mjs'
import {joinContinuation,recoverText} from '../lib/recover-text.mjs'
import {createCanvas} from '@napi-rs/canvas'

test('a reviewer cannot replace a standalone name with a question',()=>{
 const b={jp:'エマ・スミス',en:'Emma Smith',on:true,flags:[]}
 applyReview({lines:[[1,'?','Why, Emma?']]},[b])
 assert.equal(b.en,'Emma Smith')
 assert.equal(b.proposal,'Why, Emma?')
})
test('white paper preserves a line attached to the edge',()=>{
 const c=createCanvas(80,100),g=c.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,80,100);g.fillStyle='black'
 g.fillRect(0,0,3,7);g.fillRect(30,20,10,60)
 const mask=new Uint8Array(8000)
 for(let y=20;y<80;y++)mask.fill(1,y*80+30,y*80+40)
 const marks=paperInk(g.getImageData(0,0,80,100).data,80,{x:0,y:0,w:80,h:100},mask)
 assert.equal(marks[81],2)
 assert.equal(marks[40*80+32],1)
 assert.equal(paperInk(g.getImageData(0,0,80,100).data,80,{x:0,y:0,w:80,h:100},mask.fill(0)),undefined)
})
test('a rule across a caption prevents joining columns',()=>{
 const c=createCanvas(130,250),g=c.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,130,250)
 const pair=()=>[{x:45,y:10,w:70,h:210,jp:'最高の魔法',ocrScore:.99},{x:10,y:10,w:35,h:210,jp:'アイテム',ocrScore:.99}]
 const a=pair();joinContinuation(c,a);assert.equal(a.length,1);assert.equal(a[0].jp,'最高の魔法アイテム')
 g.fillStyle='black';g.fillRect(45,0,1,250)
 const b=pair();joinContinuation(c,b);assert.equal(b.length,2)
})
test('staggered balloons retain original OCR while resizing their paint regions',async()=>{
 const c=createCanvas(300,400),seg=new Float32Array(1024*400)
 for(let y=20;y<=100;y++)seg.fill(1,y*1024+104,y*1024+145)
 for(let y=80;y<=225;y++)seg.fill(1,y*1024+55,y*1024+90)
 const blocks=[{x:100,y:15,w:50,h:220,jp:'大丈夫',ocrScore:.99},{x:50,y:15,w:50,h:220,jp:'心配するな',ocrScore:.99}]
 await recoverText(c,{blocks,seg,s:1,ox:0,oy:0},{ocr(){throw Error('Unexpected OCR')}})
 assert.equal(blocks[0].jp,'大丈夫');assert.ok(blocks[0].h<100);assert.ok(blocks[1].y>65)
})
import {guardReviewOrder,bridge} from '../lib/continuity.mjs'
test('a shifted set of proposals falls back to the original draft',()=>{
 const drafts=['There are still...','Several towns on the coast.','One of them is the port.','I live there.']
 const blocks=drafts.map((draft,i)=>({draft,index:i,on:true,jp:'港',en:drafts[i+1]||'Yes.',proposal:drafts[i+1]||'Yes.',flags:[]}))
 guardReviewOrder(blocks)
 assert.deepEqual(blocks.slice(0,3).map(b=>b.en),drafts.slice(0,3))
 assert.equal(blocks[3].en,'Yes.')
})
test('one echo does not invalidate a review',()=>{
 const a={draft:'Yes.',en:'Let me tell you something.',on:true,proposal:'Let me tell you something.'}
 guardReviewOrder([a,{draft:a.en,proposal:'What?',en:'What?',on:true}])
 assert.equal(a.en,'Let me tell you something.')
})
test('a short repeated syllable becomes a false start in adjoining lobes',()=>{
 const prev={jp:'ま',en:'Really?',x:10,y:15,w:12,h:13}
 bridge(prev,{jp:'まって',en:'Wait!',x:12,y:35,w:14,h:70})
 assert.equal(prev.en,'W...')
})

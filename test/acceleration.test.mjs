import test from 'node:test'
import assert from 'node:assert/strict'
import {canOverlap,prepareRepair,useRepair} from '../lib/prepaint.mjs'
import {supportsCUDA,reviewerFile} from '../lib/accelerator.mjs'
import {continuation,splitEvidence} from '../lib/reread.mjs'
import {createCanvas} from '@napi-rs/canvas'

test('use the matching runtime only when driver support is available',()=>{
 assert.ok(supportsCUDA('CUDA UMD version    : 13.5'))
 assert.ok(supportsCUDA('CUDA version : 14.0'))
 assert.equal(supportsCUDA('CUDA version : 13.4'),false)
 assert.equal(supportsCUDA('unknown'),false)
 assert.match(reviewerFile({}),/reviewer/)
 assert.match(reviewerFile({localCUDA:true}),/cuda/)
})
test('concurrent repair is bounded by the current machine and settings',()=>{
 const opts={threads:4,repairThreads:8},ram=8*1024**3
 assert.ok(canOverlap(opts,12000,ram,24))
 for(const [v,r,c] of [[9000,ram,24],[12000,ram/2,24],[12000,ram,12]])assert.equal(canOverlap(opts,v,r,c),false)
 for(const other of [{gpu:'cpu'},{overlapRepair:false},{repairThreads:12}])assert.equal(canOverlap({...opts,...other},12000,ram,24),false)
})
test('prepared repair never overwrites new dialogue or applies a stale mask',async()=>{
 const page=createCanvas(90,90),g=page.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,90,90)
 const b={x:22,y:22,w:30,h:30,flags:[],en:'Hello',on:true}
 const work=await prepareRepair({page,det:{blocks:[b],s:1}},null,{}, {})
 assert.equal(b.box,undefined)
 assert.equal(useRepair(work,[{...b,on:false}]),undefined)
 assert.equal(useRepair(work,[{...b,x:24}]),undefined)
 b.en='Good morning'
 b.flags.push('Check speaker')
 assert.ok(useRepair(work,[b]))
 assert.equal(b.en,'Good morning')
 assert.equal(b.method,'white')
 assert.deepEqual(b.flags,['Check speaker'])
})
test('a trailing stretched syllable needs a vertically aligned continuation',()=>{
 const a={joined:3,jp:'オォー',x:10,y:15,w:26,h:180},b={joined:3,jp:'ーンッ!!',x:11,y:203,w:25,h:93}
 assert.ok(continuation(a,b))
 for(const change of [{x:60},{y:380},{jp:'待って!'},{extra:true}])assert.ok(!continuation(a,{...b,...change}))
})
test('adjacent OCR reads must reconstruct the whole line and show distinct baselines',()=>{
 const D={s:1,ox:0,oy:0,seg:new Float32Array(1024**2)}
 for(let y=5;y<70;y++)D.seg.fill(1,y*1024+50,y*1024+95)
 for(let y=40;y<110;y++)D.seg.fill(1,y*1024+5,y*1024+46)
 const r={x:50,y:0,w:50,h:120,jp:'もういいよ',ocrScore:1},l={...r,x:0,jp:'帰りましょう'}
 const b={x:0,y:0,w:100,h:120,jp:r.jp+l.jp}
 assert.equal(splitEvidence(b,r,l,D).length,2)
 assert.equal(splitEvidence(b,r,{...l,jp:'別の文です'},D),undefined)
 assert.equal(splitEvidence(b,r,{...l,ocrScore:.74},D),undefined)
 D.seg.fill(1)
 assert.equal(splitEvidence(b,r,l,D),undefined)
})

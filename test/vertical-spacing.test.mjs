import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {recoverText,splitBalloons,corroborateTerms} from '../lib/recover-text.mjs'
import {Story} from '../lib/story.mjs'

async function read(jp,rects,reading,score=.99){
 const page=createCanvas(400,480),g=page.getContext('2d')
 g.fillStyle='white'
 g.fillRect(0,0,400,480)
 g.fillStyle='black'
 for(const [x,y,w,h] of rects)g.fillRect(100+x,100+y,w,h)
 const block={jp,x:100,y:100,w:52,h:180,ocrScore:.99,confidence:.99}
 const det={blocks:[block],seg:new Float32Array(1024**2),s:1,ox:0,oy:0}
 await recoverText(page,det,{async ocr(_,tasks){
   for(const t of tasks)Object.assign(t,{jp:reading,ocrScore:score})
 }})
 return block
}

test('a disputed compound needs independent support and keeps the original OCR score',()=>{
 const first={jp:'魔法学校へ',ocrScore:.99,origin:1}
 const other={jp:'私の魔法学校',ocrScore:.99,origin:2}
 const weak={jp:'魔法字校の',ocrScore:.75,origin:3}
 const disputed={jp:'店去学校へ',ocrScore:.87,origin:4,ocrAlternatives:[['','店','魔'],['店','去','法']]}
 const fixed={...weak,sourceEdited:true}
 corroborateTerms([first,weak,disputed,fixed])
 assert.equal(weak.jp,'魔法学校の')
 assert.equal(weak.rawOCR,'魔法字校の')
 assert.equal(weak.ocrScore,.75)
 assert.equal(fixed.jp,'魔法字校の')
 assert.equal(disputed.jp,'店去学校へ')
 corroborateTerms([first,{...other,origin:1},disputed])
 assert.equal(disputed.jp,'店去学校へ')
 corroborateTerms([first,other,disputed])
 assert.equal(disputed.jp,'魔法学校へ')
})

test('a narrow ruby column must agree with the printed surname',async()=>{
 const columns=[[3,0,30,180],[34,60,14,118]]
 const b=await read('僕は田中太郎',columns,'たなかたろう')
 assert.deepEqual(b.nameReadings,{'田中':'Tanaka','田中太郎':'Tarou Tanaka'})
 const story={names:{},glossary:{}}
 Story.prototype.learnReading.call(story,b)
 assert.equal(story.glossary['田中太郎'],'Tarou Tanaka')
 const saved={pages:[],runPages:[]}
 Story.prototype.commit.call(saved,'page',[{...b,on:true,en:'I am Tarou Tanaka.'}])
 const reopened={names:{},glossary:{}}
 Story.prototype.learnReading.call(reopened,JSON.parse(JSON.stringify(saved.pages[0].lines[0])))
 assert.deepEqual(reopened.glossary,story.glossary)
 Story.prototype.commit.call(saved,'page',[{...b,on:true,corrected:true,en:'I am Taro Tanaka.'}])
 assert.equal(saved.pages[0].lines[0].nameReadings,undefined)
 const custom={names:{},glossary:{'田中太郎':'Taro Tanaka'}}
 Story.prototype.learnReading.call(custom,b)
 assert.deepEqual(custom.glossary,{'田中太郎':'Taro Tanaka'})
 assert.equal((await read('僕は田中太郎',columns,'やまだたろう')).nameReadings,undefined)
 assert.equal((await read('僕は田中太郎',columns,'たなかたろう',.5)).nameReadings,undefined)
})

test('only a continuous sloping balloon edge can exclude artwork from a split column',()=>{
 const page=createCanvas(200,240),g=page.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,200,240)
 g.fillStyle='black'
 for(let i=0;i<5;i++)g.fillRect(103,i*16,13,14)
 g.fillRect(109,120,7,26)
 const height=()=>splitBalloons({w:100,h:160},{},()=>[
   {x:100,y:0,w:20,h:146},{x:44,y:28,w:45,h:132}
 ],page)[0].h
 assert.equal(height(),146)
 for(let i=0;i<20;i++)g.fillRect(100+i,90+Math.floor(i/2),1,2)
 assert.equal(height(),146)
 for(let i=20;i<28;i++)g.fillRect(100+i,90+Math.floor(i/2),1,2)
 assert.equal(height(),84)
})

test('a detached lookalike needs independent evidence and matching following text',async()=>{
 const columns=[[19,1,30,60],[19,80,30,99]]
 const source='ボクロが痛い'
 const b=await read(source,columns,'口が痛')
 assert.equal(b.jp,'ボク、口が痛い')
 assert.equal(b.rawOCR,source)
 assert.equal((await read(source,columns,'口の痛')).jp,source)
 assert.equal((await read(source,columns,'口が痛',.6)).jp,source)
 assert.equal((await read(source,[[19,0,30,179]],'口が痛')).jp,source)
})

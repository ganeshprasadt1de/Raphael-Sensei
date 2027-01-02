import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {textCrop,Vision} from '../lib/vision.mjs'

test('a long printed rule can end in punctuation, endless marks remain truncated',async()=>{
  const v=Object.create(Vision.prototype)
  v.vocab=['','','','','雨','―','!']
  for(const stop of [true,false]){
    const b={}
    const decoder={begin:async()=>async(_,k)=>{
      const data=new Float32Array(7)
      data[k<=3?4:!stop||k<=15?5:k===16?6:3]=20
      return {data,dims:[1,1,7],dispose(){}}
    }}
    await v.decode([b],{},decoder)
    if(stop){
      assert.equal(b.jp,'雨雨雨'+'―'.repeat(12)+'!')
      assert.equal(b.truncated,undefined)
    }else{
      assert.equal(b.truncated,true)
      assert.equal(b.jp.length,19)
    }
  }
})

function crop({length=93,x=19,width=3,gap=3,following=true}={}){
  const page=createCanvas(400,400),g=page.getContext('2d')
  g.fillStyle='white'
  g.fillRect(0,0,400,400)
  g.fillStyle='black'
  g.fillRect(x,2,width,length)
  if(following)g.fillRect(4,2+length+gap,32,28)
  const box=Object.freeze({x:0,y:0,w:40,h:190})
  return textCrop(page,box)
}

test('a centered rule ends before a separate vertical caption',()=>{
  assert.deepEqual(crop(),{x:0,y:95,w:40,h:95})
})

test('keep ordinary strokes, borders, connected marks and isolated punctuation',()=>{
  for(const options of [{length:32},{x:2},{width:10},{gap:0},{following:false},{gap:28}]){
    assert.equal(crop(options).y,0,JSON.stringify(options))
  }
})
import {Translator} from '../lib/translator.mjs'

test('Instant preserves the pause around a single character question in one pass',async()=>{
 const tx=new Translator('',{instant:true,profile:'fast'})
 let calls=0
 tx.ask=async prompt=>{
   calls++
   assert.deepEqual(JSON.parse(prompt.split('原文：').at(-1)),['誰?','何?','…誰だ?'])
   return JSON.stringify(['Who?','...What?','...Who is it?'])
 }
 const blocks=['...誰?','…何?','...誰だ?'].map((jp,index)=>({jp,index,ocrScore:1,confidence:1}))
 await tx.translate(blocks)
 assert.deepEqual(blocks.map(b=>b.en),['...Who?','...What?','...Who is it?'])
 assert.equal(calls,1)
})
import {joinComplements} from '../lib/lexicon.mjs'
test('a small kana split from one printed column stays with its word',()=>{
 const make=(jp,y,h,origin=0)=>({jp,x:40,y,w:42,h,origin,confidence:.95,ocrScore:.99})
 const parts=[make('待',20,39),make('っ',73,27),make('て',120,40)]
 joinComplements(parts)
 assert.deepEqual(parts.map(b=>b.jp),['待って'])
 assert.equal(parts[0].h,140)
 for(const change of [{origin:1},{x:120},{y:160},{ocrScore:.4},{approved:'Check'},{truncated:true}]){
   const separate=[make('待',20,39),{...make('っ',73,27),...change}]
   joinComplements(separate)
   assert.equal(separate.length,2)
 }
})
test('Instant marks rhetorical adjective questions without changing the source',async()=>{
 const tx=new Translator('',{instant:true,profile:'fast'})
 const texts=['寒いじゃねぇか','面白いじゃねーか','高いじゃねぇから','暑いじゃねぇか!']
 tx.ask=async prompt=>{
   assert.deepEqual(JSON.parse(prompt.split('原文：').at(-1)),['寒いじゃねぇか？','面白いじゃねーか？',...texts.slice(2)])
   return JSON.stringify(['Cold, right?', 'Interesting, huh?', 'Because it is expensive', 'Hot, huh!'])
 }
 const blocks=texts.map((jp,index)=>({jp,index,ocrScore:1,confidence:1}))
 await tx.translate(blocks)
 assert.deepEqual(blocks.map(b=>b.jp),texts)
})

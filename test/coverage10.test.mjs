import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseSpelling} from '../lib/translator.mjs'
import {inferTerms,useTerms} from '../lib/terms.mjs'
import {normalizeReading,effects} from '../lib/effects.mjs'
import {gradientPaper} from '../lib/cleanup.mjs'
import {address} from '../lib/characters.mjs'
import {naturalPhrasing} from '../lib/continuity.mjs'

test('foreign name correction requires matching consonants and two readings',()=>{
 assert.equal(chooseSpelling('Roberto',['Robert','Robert']),'Robert')
 assert.equal(chooseSpelling('Roberto',['Robert','Robin']),undefined)
 assert.equal(chooseSpelling('Roberto',['Robert']),undefined)
})
test('chapter name evidence resists an unrelated spelling and respects protected terms',()=>{
 const blocks=['Otsuki','Ozuki','Ozuki'].map((en,i)=>({jp:'大月'+['さん','君','様'][i],en,ocrScore:.99,on:true}))
 const hints=inferTerms([{det:{blocks}}],{})
 const b={...blocks[0],draft:'Otsuki',proposal:'Taylor',en:'Taylor',flags:[]}
 useTerms([b],hints,{})
 assert.equal(b.en,'Ozuki')
 b.en='Taylor'
 useTerms([b],hints,{大月:'Otsuki'})
 assert.equal(b.en,'Taylor')
})
test('an isolated kana needs its printed ellipsis',()=>{
 assert.equal(normalizeReading('じ'),undefined)
 assert.equal(normalizeReading('ジ…'),'じー')
 const b={jp:'じ…',ocrScore:.97,extra:true,flags:[],w:33,h:36}
 effects([b],{},{autoEffects:true})
 assert.equal(b.en,'STARE...')
})
test('gradient repair preserves the margins and rejects a line crossing the area',()=>{
 const W=60,H=120,r={x:20,y:10,w:20,h:94}
 const data=new Uint8ClampedArray(W*H*4)
 for(let y=0;y<H;y++)data.fill(255-y/2,4*y*W,4*(y+1)*W)
 data.fill(0,4*(50*W+25),4*(50*W+35))
 const copy=data.slice()
 assert.equal(gradientPaper(data,W,H,r),true)
 assert.equal(data[4*(50*W+25)],230)
 assert.equal(data[4*(50*W+15)],copy[4*(50*W+15)])
 copy.fill(0,4*(50*W),4*(51*W))
 const before=copy.slice()
 assert.equal(gradientPaper(copy,W,H,r),false)
 assert.deepEqual(copy,before)
})
test('a stretched honorific still resolves the known addressee',()=>{
 assert.equal(address('田中くーん!',{'田中':'Tanaka'}),'Tanaka')
})
test('a title with one honorific has one form of address',()=>{
 const b={jp:'将軍殿',en:'Your Excellency the General, please wait.'}
 naturalPhrasing(b)
 assert.equal(b.en,'General, please wait.')
})
test('the letterer gets prose without model emphasis delimiters',()=>{
 const b={jp:'日本語',en:'What a **great** *day*!'}
 naturalPhrasing(b)
 assert.equal(b.en,'What a great day!')
 const c={jp:'*注意*',en:'*Warning*'}
 naturalPhrasing(c)
 assert.equal(c.en,'*Warning*')
})
test('repeat evidence stays with the nearby marks',()=>{
 const blocks=[10,40,400].map(x=>({extra:true,x,y:5,w:20,h:18,jp:'ブン',flags:[],ocrScore:.98,on:false}))
 effects(blocks,{}, {autoEffects:true})
 assert.deepEqual(blocks.map(b=>b.on),[true,true,false])
})
test('a repeated phonetic name can settle a contested voicing',()=>{
 const blocks=['オヅキは','オヅキの','大月様','大月君','でも大月だよ'].map((jp,i)=>({jp,en:i<3?'Ozuki':'Otsuki',on:true,ocrScore:i===2?.91:.98}))
 assert.equal(inferTerms([{det:{blocks}}],{})[0].name,'Ozuki')
 assert.deepEqual(inferTerms([{det:{blocks:blocks.slice(1)}}],{}),[])
})
import {localizeAddress} from '../lib/characters.mjs'
test('printed names only reorder the same two names in a label',()=>{
 const b={on:true,jp:'山田花子学生',en:'Yamada Hanako, student,',nameReadings:{山田花子:'Hanako Yamada'},ruby:'やまだ はなこ'}
 localizeAddress(b,{})
 assert.equal(b.en,'Hanako Yamada, student')
 b.en='Yamada Akari, student'
 localizeAddress(b,{})
 assert.equal(b.en,'Yamada Akari, student')
})
test('a recipient and a source have different roles',()=>{
 const b={on:true,jp:'田中さんに引き継いでほしい',ocrScore:.99,en:'I want you to take over from Tanaka.'}
 const c={...b,jp:'田中さんから引き継いでほしい'}
 for(const block of [b,c])localizeAddress(block,{田中:'Tanaka'})
 assert.equal(b.en,'I want you to take over, Tanaka.')
 assert.equal(c.en,'I want you to take over from Tanaka.')
})

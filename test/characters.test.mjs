import test from 'node:test'
import assert from 'node:assert/strict'
import {address,localizeAddress,panelOrder,trackPage,connectCast,applyCast,characterHistory} from '../lib/characters.mjs'
import {inferTerms,useTerms} from '../lib/terms.mjs'
import {restoreFlat} from '../lib/cleanup.mjs'
import {captionBox} from '../lib/placement.mjs'
import {corroborated} from '../lib/captions.mjs'
import {RepairProcess} from '../lib/repair-process.mjs'
import {fields,record} from '../lib/graph.mjs'
const rect=(x,y,w,h)=>({x,y,w,h})
const block=(jp,en,index=0)=>({jp,en,index,order:index,on:true,flags:[]})
const names={'レイ':'Ray'}
test('only direct address gives evidence about the listener',()=>{
 assert.equal(address('レイさん、来て！',names),'Ray')
 assert.equal(address('レイヴンさん！',names),undefined)
 assert.equal(address('レイが来た',names),undefined)
 const b=block('レイ！','Rei!')
 localizeAddress(b,names)
 assert.equal(b.en,'Ray!');assert.equal(b.addressee,'Ray')
 const c=block('レイさん、待って','Wait, Rei!')
 localizeAddress(c,names);assert.equal(c.en,'Wait, Rei!')
 for(const key of ['corrected','approved','extra']){
   const b={...block('レイ！','Rei!'),[key]:true}
   localizeAddress(b,names);assert.equal(b.en,'Rei!')
 }
})
test('right panel before left with staggered first words and stable column order',()=>{
 const panels=[rect(0,200,120,190),rect(130,210,120,180),rect(0,0,250,180)]
 const blocks=[rect(20,25,30,70),rect(90,208,20,45),rect(185,260,30,70),rect(140,310,25,50),rect(20,240,30,40)].map((t,index)=>({...t,index,order:index}))
 panelOrder(blocks,panels)
 assert.deepEqual(blocks.map(b=>b.index),[0,2,3,1,4])
 panelOrder(blocks,panels)
 assert.deepEqual(blocks.map(b=>b.index),[0,2,3,1,4])
})
const vec=Buffer.from(new Float32Array([1,0]).buffer).toString('base64')
const tracks={panels:[rect(0,0,300,300)],people:[{...rect(0,60,90,200),appearance:vec},{...rect(170,60,90,200),appearance:vec}],texts:[{...rect(120,10,40,90),dialog:.96,links:[.96,.28]}],affinity:[[1,.99],[.99,1]]}
test('speaker and listener stay distinct within one panel even when their features look alike',()=>{
 const b={...block('レイさん！','Rei!'),...rect(120,10,40,90)}
 const cast=trackPage({tracks,id:'sample',det:{blocks:[b]}},names)
 assert.equal(cast[0].name,undefined);assert.equal(cast[1].name,'Ray')
 assert.notEqual(cast[0].key,cast[1].key)
 assert.equal(b.person.index,0)
 const c={...block('レイさん！','Rei!'),...rect(120,10,40,90)}
 const ambiguous={...tracks,texts:[{...tracks.texts[0],links:[.94,.93]}]}
 const pair=trackPage({tracks:ambiguous,id:'sample',det:{blocks:[c]}},names)
 assert.equal(c.person,undefined);assert.ok(pair.every(p=>!p.name))
})
test('similarity refuses close competitors, preserves anchors and never chains an inferred match',()=>{
 const p=(id,v,name,source)=>({id,cast:[{key:id+'/0',name,source,v}]})
 const src=p('a',[1,0],'Ray','local'),dest=p('b',[.98,.2])
 connectCast([src,dest]);assert.equal(dest.cast[0].name,'Ray');assert.equal(dest.cast[0].match,'a/0')
 const unknown=p('c',[1,0])
 connectCast([dest,unknown]);assert.equal(unknown.cast[0].name,undefined)
 const competitor=p('d',[1,0],'Alice','local')
 connectCast([src,competitor,unknown]);assert.equal(unknown.cast[0].name,undefined)
 assert.deepEqual(characterHistory([]),{portraits:[],addresses:[]})
})
test('approved names take priority and repeated motions have no human speaker',()=>{
 const lines=[{...block('ゆら','Sway'),speaker:'Man',dictionaryId:1},{...block('はい！','Yes!',1),speaker:'Sam'}]
 applyCast(lines,{},[],new Set([1]))
 assert.equal(lines[0].speaker,undefined)
 assert.equal(lines[1].speaker,'Sam')
})
test('title, matching phonetics and a singular context must support a joined name',()=>{
 const a=block('マルデルってやつ','The Mar-Del are soldiers who patrol the city.')
 const b=block('マルデルが','Mardell is here.'),c=block('大将軍','General'),d=block('マルデルには','Mardell…')
 const pages=[{det:{blocks:[a]}},{det:{blocks:[b,c,d]}}]
 assert.deepEqual(inferTerms(pages,{'マルデル':'Mar-Del'}),[])
 assert.deepEqual(inferTerms([{det:{blocks:[a,c,d]}}],{}),[])
 const hints=inferTerms(pages,{})
 useTerms([a,b,d],hints,{})
 assert.equal(a.en,'Mardel is a soldier who patrols the city.')
 assert.equal(b.en,'Mardel is here.');assert.equal(d.en,'Mardel…')
})
test('solid fills take precedence only over overlapping mask pixels',()=>{
 const pixels=new Uint8ClampedArray(4*5*4).fill(91)
 restoreFlat(pixels,5,[{r:rect(1,1,3,2),value:0}],[{r:rect(2,2,3,1),map:[1,0,1]}])
 assert.deepEqual(Array.from(pixels.slice(48,52)),[0,0,0,91])
 assert.equal(pixels.filter(v=>v!==91).length,3)
})
test('caption placement avoids a face, existing speech and the original effect',()=>{
 const b=rect(150,90,70,80),other={box:{x:190,y:195,w:120,h:48},on:true}
 const scene={panels:[rect(0,0,400,300)],people:[rect(115,20,120,140)]}
 const result=captionBox(new Uint8Array(4*400*300).fill(255),400,300,b,[b,other],scene,80,30)
 assert.ok(result.box.x+40<=150||result.box.x-40>=220)
 assert.equal(result.reverse,false)
})
test('ambiguous sounds need independent corroboration',()=>{
 assert.equal(corroborated(['どん','とん','どん']),undefined)
 assert.equal(corroborated(['どん','とん','どん','ドン']),'BOOM')
 assert.equal(corroborated(['どん','とん','とっ']),undefined)
})
test('graph rewriting refuses malformed input and preserves opaque records',()=>{
 const sample=record(7,Buffer.alloc(270,7))
 assert.deepEqual(fields(sample)[0].raw,sample)
 assert.throws(()=>fields(sample.subarray(0,10)))
})
test('a disconnected repair child releases the reviewer on Windows',{timeout:6000},async()=>{
 const p=new RepairProcess({})
 await new Promise(resolve=>setTimeout(resolve,300))
 await p.close()
 assert.equal(p.child.connected,false)
})

import {voiceExamples,recoverTurns} from '../lib/characters.mjs'
import {applyReview} from '../lib/review.mjs'
test('a repeated unnamed role must have support from multiple frames',()=>{
 const lines=[0,1].map(i=>({...block('待って','Wait!',i),...rect(60,200*i+25,40,40)}))
 const s={panels:[rect(0,0,200,170),rect(0,200,200,170)],people:[rect(0,30,50,100),rect(0,230,50,100)],texts:lines.map((b,j)=>({...b,dialog:.8,links:j?[.1,.91]:[.89,.1]}))}
 const current={det:{blocks:lines},cast:[{},{}],tracks:s}
 applyReview({lines:[[1,'Guard','Wait!'],[2,'Guard','Wait!']],cast:[]},lines)
 assert.equal(lines[0].speaker,undefined)
 recoverTurns(current,[],new Set([0]))
 assert.equal(lines[1].speaker,undefined)
 recoverTurns(current,[],new Set())
 assert.equal(lines[1].speaker,'Guard')
})
test('a monologue needs other evidence from the same chapter, and a competing voice blocks it',()=>{
 const p={id:'a',chapter:'one',cast:[{name:'Rin'}],det:{blocks:[{...block('僕がやる','I will do it.'),person:{index:0,score:.97}}]}}
 const examples=voiceExamples([p])
 assert.equal(examples[0].name,'Rin')
 const lines=['僕は走った','急いでいた','止まれ'].map((jp,i)=>({...block(jp,['I ran.','In a hurry.','Stop!'][i],i),...rect(i*60,i===2?160:10,40,50),speakerSuggestion:'Speaker'}))
 Object.assign(lines[2],{speaker:'Rin',speakerId:'c'})
 const current={id:'b',chapter:'one',cast:p.cast,tracks:{panels:[rect(0,0,200,100),rect(0,120,200,120)]},det:{blocks:lines}}
 for(const refs of [[],[{...examples[0],chapter:'two'}],[...examples,{...examples[0],name:'Sam'}]]){
   recoverTurns(current,refs,new Set())
   assert.equal(lines[0].speaker,undefined)
 }
 recoverTurns(current,examples,new Set())
 assert.equal(lines[0].speaker,'Rin')
 assert.equal(lines[1].speaker,'Rin')
 assert.equal(lines[0].voiceExample,'a')
})
import {bubbleRoles} from '../lib/characters.mjs'
test('a visual speaker, listener and reported person need independent evidence',()=>{
 const b={...block('レイさん！','Ray!'),index:0,ocrScore:1,...rect(120,10,40,90),person:{index:0,score:.96,speech:.96}}
 const named={'レイ':'Ray','ミレナ':'Milena'}
 const cast=[{name:'Sam',source:'local'}]
 assert.deepEqual(bubbleRoles([b],named,tracks,cast),{0:{listener:'Ray',speaker:'Sam'}})
 assert.deepEqual(bubbleRoles([b],named,tracks,[{name:'Ray',source:'local'}]),{0:{listener:'Ray'}})
 const reply={...b,jp:'ミレナは帰るって言ってた',en:'Milena said she was leaving.'}
 assert.deepEqual(bubbleRoles([reply],named),{0:{reported:['ミレナ','Milena']}})
 assert.deepEqual(bubbleRoles([{...reply,ocrScore:.6}],named,tracks,cast),{})
 assert.deepEqual(bubbleRoles([{...b,person:{...b.person,score:.6}}],named,tracks,cast),{0:{listener:'Ray'}})
 assert.deepEqual(bubbleRoles([{...b,jp:'レイは帰った'}],named),{})
})

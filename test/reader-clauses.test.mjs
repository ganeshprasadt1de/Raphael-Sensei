import test from 'node:test'
import assert from 'node:assert/strict'
import {mangaReading,alignReadings,joinComplements,nameCall} from '../lib/lexicon.mjs'
import {elapsedClauses,standardDialogue,dialogueSubjects,delayedSubject,participantReadings,interruptedCall,uncertainFragment} from '../lib/translator.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {recoverText} from '../lib/recover-text.mjs'
import {hints} from '../lib/dictionary.mjs'
import {Story} from '../lib/story.mjs'

test('a printed family name can establish a reading without a given name',()=>{
 const line={jp:'田中さん！',ruby:'たなか',nameReadings:{田中:'Tanaka'}}
 const book={glossary:{},names:{}}
 for(const change of [{corrected:true},{ruby:'やまだ'},{jp:'田中です'}])
   Story.prototype.learnReading.call(book,{...line,...change})
 assert.deepEqual(book.glossary,{})
 Story.prototype.learnReading.call(book,line)
 assert.deepEqual(book.glossary,{田中:'Tanaka'})
 book.glossary.田中='TANAKA'
 Story.prototype.learnReading.call(book,line)
 assert.equal(book.glossary.田中,'TANAKA')
})

const box=jp=>({jp,ocrScore:.98,confidence:.96,x:50,y:0,w:25,h:120,origin:1})
test('a weak split effect cannot displace the following speech',()=>{
 const fragment={...box('ウ'),confidence:.52,ocrScore:.8}
 const other={...box('ォォ'),confidence:.52,ocrScore:.55}
 assert.ok(uncertainFragment(fragment,[fragment,other]))
 for(const change of [{origin:3},{sourceEdited:true},{confidence:.95},{ocrScore:.97},{jp:'はい'}])
   assert.equal(uncertainFragment({...fragment,...change},[other]),false)
})
test('a hesitant name needs the same opening sound and an adjacent call',()=>{
 const fragment=box('た…'),call=box('田中さん！')
 assert.equal(interruptedCall(fragment,call),'Ta...')
 assert.equal(interruptedCall(fragment,box('宮本！')),undefined)
 assert.equal(interruptedCall(fragment,{...call,speaker:'other'}),undefined)
 assert.equal(interruptedCall({...fragment,ocrScore:.86},call),undefined)
 assert.equal(interruptedCall({...fragment,ocrScore:.86},{...call,ruby:'たなか'}),'Ta...')
})
test('a short question keeps shared modifiers without replacing a glossary entry',()=>{
 assert.equal(hints(['一回戦か！？']),'一回戦≈first game / first round')
 assert.equal(hints(['一回戦か！？'],{一回戦:'Round One'}),'')
 assert.equal(hints(['一回戦かどうか']),'')
})
test('a refusal after receiving help keeps the same speaker and beneficiary',()=>{
 const pair=['田中さんは僕を助けたの！見捨ててなんてできない！','田中さんは僕を助けたの！食べてなんていけない！']
 assert.deepEqual(standardDialogue(pair.map(box)),['田中は僕を助けたの！僕は田中を見捨ててなんてできない！',pair[1]])
 assert.deepEqual(standardDialogue(['返しッ…やがれッ！','声がッ…出んねェ！','車がッ…通んねェ！'].map(box)),['返しやがれ！','声がッ…出んねェ！','車が通らない！'])
})
test('a trailing first person subject belongs to the question, not the next statement',()=>{
 const pair=['どこに…','行ったんだ？僕','足が…震える…','足が…震えない…'].map(box)
 assert.deepEqual(delayedSubject(pair,pair),[[0,'僕はどこに行ったんだ？']])
 assert.deepEqual(standardDialogue(pair).slice(2),['足が震える…','足が…震えない…'])
 pair[0].panel=3
 assert.deepEqual(delayedSubject(pair,pair),[])
})
test('preserve the listener through reassurance and distinguish pledges from literal shares',()=>{
 const group=['田中','それで十分だ','田中はよくやったよ'].map(box)
 assert.equal(participantReadings(group).get(group[2]),'田中、あなたはよくやったよ')
 group[2].speaker='Other'
 assert.equal(participantReadings(group).size,0)
 const pair=['田中の分も必ず勝とう','田中の分も必ず食べよう']
 assert.deepEqual(standardDialogue(pair.map(box)),['田中のためにも必ず勝とう',pair[1]])
})
test('a beneficiary needs matching evidence across the page turn',()=>{
 const pair=['僕が助けてあげられたら','田中のために走る'].map(box)
 const recent=['ごめん → Sorry','田中さん… → Tanaka...']
 assert.equal(participantReadings(pair,{},recent).get(pair[0]),'僕が田中を助けてあげられたら')
 assert.equal(participantReadings(pair,{},recent.slice(1)).size,0)
 assert.equal(participantReadings([...pair,box('宮本のためにも')],{},recent).size,0)
})
test('a count followed by praise can identify the actor without inventing a pronoun',()=>{
 const pair=['あの短時間で何個作ったの？','やっぱり田中はすごい']
 const lines=pair.map(box)
 assert.equal(dialogueSubjects(pair,lines)[0],'あの短時間で田中が何個作ったの？')
 const explicit=['僕は'+pair[0],pair[1]]
 assert.deepEqual(dialogueSubjects(explicit,explicit.map(box)),explicit)
 lines[1].speakerId=2
 assert.deepEqual(dialogueSubjects(pair,lines),pair)
})
test('a conditional before a request is distinct from a standalone name',()=>{
 const pair=[box('なら'),box('鍵を取って！')]
 assert.deepEqual(standardDialogue(pair),['それなら','鍵を取って！'])
 assert.equal(standardDialogue(pair,{なら:'Nara'})[0],'なら')
 assert.equal(standardDialogue([pair[0],{...pair[1],speaker:'other'}])[0],'なら')
 assert.equal(standardDialogue([box('え・・・？')])[0],'え…？')
 assert.equal(standardDialogue([box('エ・リ・カ')])[0],'エ・リ・カ')
})
test('a family name needs a matching count of printed kana and two clear readings',async()=>{
 const c=createCanvas(200,300),g=c.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,200,300)
 g.fillStyle='black';g.fillRect(51,11,30,120)
 for(let i=0;i<3;i++)g.fillRect(84,12+i*20,13,16)
 async function read(a,b,low=.86){
   const line={...box('田中さん！'),y:10,w:50,h:150}
   await recoverText(c,{blocks:[line]},{ocr(_,tasks){
     tasks.forEach((v,i)=>Object.assign(v,{jp:i?b:a,ocrScore:i?low:.93}))
   }})
   return line.nameReadings
 }
 assert.deepEqual(await read('たなか','たなか'),{田中:'Tanaka'})
 assert.equal(await read('たなか','やまだ'),undefined)
 assert.equal(await read('たなか','たなか',.7),undefined)
 assert.equal(await read('やまだ','やまだ'),undefined)
 assert.equal(await read('みやもと','みやもと'),undefined)
 assert.equal(nameCall(box('田中さん！'),{田中:'Tanaka'}),'Tanaka!')
 assert.equal(nameCall(box('田中さん！'),{},true),undefined)
})
test('keep the auxiliary in the original vertical balloon',()=>{
 const pair=()=>[box('待って'),{...box('ください！'),x:25}]
 const ok=pair()
 joinComplements(ok)
 assert.equal(ok[0].jp,'待ってください！')
 for(const change of [{sourceEdited:true},{speaker:'A'},{origin:2},{ocrScore:.7}]){
   const split=pair()
   Object.assign(split[1],change)
   joinComplements(split)
   assert.equal(split.length,2)
 }
})
test('resolve a repeated noun only with visual and contextual evidence',()=>{
 const echo=()=>({...box('ロ…？'),ocrAlternatives:[['','ロ','口']]})
 const context=[box('「口」を閉じて'),box('口を開けて')]
 const b=echo()
 alignReadings([b,...context])
 assert.equal(b.jp,'口…？')
 assert.equal(b.rawOCR,'ロ…？')
 for(const change of [{sourceEdited:true},{ocrAlternatives:[]},{ocrScore:.8}]){
   const untouched={...echo(),...change}
   alignReadings([untouched,...context])
   assert.equal(untouched.jp,'ロ…？')
 }
 const missing=echo()
 alignReadings([missing])
 assert.equal(missing.jp,'ロ…？')
})
test('identify a call and separate two people in a request',()=>{
 assert.equal(nameCall(box('宮本ッ!!')),'Miyamoto!!')
 assert.equal(nameCall(box('宮本ッ!!'),{宮本:'Mike'}),undefined)
 assert.equal(mangaReading('宮本鬼塚を頼む'),'Miyamoto、Onizukaのことを頼む')
 assert.equal(mangaReading('宮本鬼塚を頼む',{宮本鬼塚:'Team'}),'宮本鬼塚を頼む')
})
test('duration and its starting event can span several boxes',()=>{
 const a=['どのくらい','経ったの','彼が学校に','来て'].map(box)
 assert.deepEqual(elapsedClauses(a,a),[[0,'どのくらい経ったの'],[2,'彼が学校に来てから']])
 a[1].speaker='other'
 assert.deepEqual(elapsedClauses(a,a),[])
})

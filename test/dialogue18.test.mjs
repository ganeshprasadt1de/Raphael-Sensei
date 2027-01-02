import {reading} from '../lib/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {standardDialogue,delayedComparison} from '../lib/translator.mjs'
import {resolveSpeakers} from '../lib/characters.mjs'
import {editPage} from '../lib/editorial.mjs'
const line=(jp,index=0)=>({index,order:index,jp,ocrScore:.99,on:true,flags:[]})
test('Regional grammar keeps the original OCR and manual readings intact',()=>{
 const lines=[line('ワイらは行くで'),line('声がちゃいますね先生'),{...line('ワイが行く'),sourceEdited:true}]
 const original=structuredClone(lines)
 assert.deepEqual(standardDialogue(lines),['俺たちは行くで','声が違いますね、先生','ワイが行く'])
 assert.deepEqual(lines,original)
 assert.deepEqual(standardDialogue([line('店がちゃいますね')]),['店がちゃいますね'])
})
test('A delayed comparison needs an explicit second person and adjacent lines',()=>{
 const a=line('君は似てるね'),b=line('昔の先生にね',1)
 assert(delayedComparison(a,b))
 for(const x of [{jp:'彼は似てるね'},{order:5},{corrected:true},{ocrScore:.35}])assert(!delayedComparison({...a,...x},b))
 a.en='You look like her...';b.en='You resemble Professor Smith.'
 editPage([a,b],[],{},reading)
 assert.equal(a.en,'You resemble…')
 assert.equal(b.en,'Professor Smith.')
})
test('A direct address cannot outvote a self introduction for the same portrait',()=>{
 const intro={...line('アリスと申します'),draft:'I’m Alice.',en:'I’m Alice.',speakerId:'p1',speaker:'Alice'}
 const call={...line('ありがとうエリカさん',1),speaker:'Erika',speakerId:'p1',en:'Thank you, Erika!'}
 const approved={...call,index:2}
 const different={...call,index:3,speakerId:'p2'}
 resolveSpeakers([intro,call,approved,different],new Set([2]))
 assert.equal(call.speaker,'Alice')
 assert.equal(approved.speaker,'Erika')
 assert.equal(different.speaker,undefined)
 assert.equal(different.speakerSuggestion,'Erika')
})
test('A victim name is evidence for an object, not a speaker',()=>{
 const b={...line('サムを助けた'),speaker:'Sam',en:'I helped Sam.'}
 resolveSpeakers([b],new Set())
 assert.equal(b.speaker,undefined)
 const c={...b,speaker:'Sam',en:'I helped Anna.'}
 resolveSpeakers([c],new Set())
 assert.equal(c.speaker,'Sam')
})

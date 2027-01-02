import test from 'node:test'
import assert from 'node:assert/strict'
import {bridge,keepTitle} from '../lib/continuity.mjs'
import {editPage} from '../lib/editorial.mjs'
import {reading} from '../lib/review.mjs'
import {agreeEffect,impact} from '../lib/captions.mjs'

const line=(jp,en,more={})=>({jp,en,on:true,flags:[],...more})
test('a stretched final nasal with a false start can still match a dictionary word',()=>{
 const person=line('ニッ...ニンゲェーーンッ!!','Grr!')
 const other=line('ニッ...ニンガァーーンッ!!','Grr!')
 const clean=line('ニンゲン','Human.')
 editPage([person,other,clean],[],{},reading)
 assert.equal(person.en,'H... human!')
 assert.equal(person.dictionaryId,'1366770')
 assert.equal(other.en,'Grr!')
 assert.equal(clean.en,'Human.')
})
test('a split imperative keeps its pause and mentions the object once',()=>{
 const a=line('それを','that'),b=line('読みなさい','Read that')
 bridge(a,b)
 assert.deepEqual([a.en,b.en],['That...','...read it.'])
 for(const guard of [{corrected:true},{approved:'that'},{speaker:'Mina'}]){
   const pair=[line('それを','that',guard),line('読みなさい','Read that',{speaker:'Leo'})]
   editPage(pair,[],{},reading)
   assert.equal(pair[1].en,'Read that')
 }
})
test('a causative with plural evidence retains the affected group',()=>{
 const prev=line('兵士たち','The soldiers')
 const en='If we bury them, she cannot revive easily.'
 const b=line('復活させられない',en)
 bridge(prev,b)
 assert.equal(b.en,'If we bury them, she cannot revive them easily.')
 for(const jp of ['復活できない','戻れない']){
   const b=line(jp,en)
   bridge(prev,b)
   assert.equal(b.en,en)
 }
})
test('an earlier unambiguous title supports old and modern kanji',()=>{
 const earlier=line('帝国騎士','Imperial Knight')
 const b=line('帝國騎士は','The Imperial Realm Knight')
 keepTitle(b,[earlier])
 assert.equal(b.en,'The Imperial Knight')
 for(const history of [[],[line('異国騎士','Imperial Knight')],[earlier,line('帝国騎士','Imperial Court Knight')]]){
   const b=line('帝國騎士は','The Imperial Realm Knight')
   keepTitle(b,history)
   assert.equal(b.en,'The Imperial Realm Knight')
 }
})
test('a visual effect needs matching kana or agreement with an action check',()=>{
 assert.equal(agreeEffect('きゅっ','「キュッ」'),'SQUEEZE')
 assert.equal(agreeEffect('ギャッ','ぎゅっ','ぎゅっ|squeezing|squeeze'),'SQUEEZE')
 for(const args of [['ガガガ','ガガガ'],['NONE','NONE'],['ぎゃっ','ぎゅっ'],['ぎゃっ','ぎゅっ','ぽん|bursting|POP'],['ぎゃっ','ぎゅっ','ぎゅっ|step|STEP']])
   assert.equal(agreeEffect(...args),undefined)
})

import {streamBudget,readDrafts} from '../lib/draft-stream.mjs'
import {Readable} from 'node:stream'
import {readingVersion} from '../lib/reread.mjs'
import {checkAttribution} from '../lib/attribution.mjs'
test('a stream preserves ordered drafts and rejects an incomplete batch',async()=>{
 const rows=[{a:'hello\nworld'},{b:'ふわっ'}]
 const encoded=rows.map(r=>JSON.stringify(r)+'\n').join('')
 const read=async s=>Array.fromAsync(readDrafts(Readable.from(s)))
 assert.deepEqual(await read([encoded.slice(0,5),encoded.slice(5),'done\n']),rows)
 await assert.rejects(read([encoded]),/before completion/)
 await assert.rejects(read(['nonsense\n','done\n']))
})
test('overlapped OCR leaves room for translation and the desktop',()=>{
 const opts={localCUDA:true,threads:4,ocrThreads:12,repairThreads:8},ram=10*1024**3
 assert.equal(streamBudget(opts,12500,ram,24),8)
 for(const alt of [{localCUDA:false},{overlapDraft:false},{gpu:'cpu'}])
   assert.equal(streamBudget({...opts,...alt},13000,ram,24),0)
 assert.equal(streamBudget(opts,11000,ram,24),0)
 assert.equal(streamBudget(opts,12500,ram,16),0)
 assert.equal(streamBudget(opts,13000,ram/2,24),0)
})
test('reprocessing uses the same OCR geometry as the saved editor',()=>{
 assert.equal(readingVersion(),2)
 assert.equal(readingVersion({blocks:[]}),1)
 assert.equal(readingVersion({readingVersion:2,blocks:[]}),2)
 assert.equal(readingVersion({readingVersion:1,blocks:[]}),1)
})
test('contradictory replies do not teach a guessed speaker to the next page',()=>{
 const scene={cast:[['Ranger','coat']],links:[],summary:'A ranger shouts yes.'}
 const a=line('皆ここに来てくれ!','Everyone, come here!',{index:1,speaker:'Ranger'})
 const b=line('はいっ!','Yes!',{index:2,speaker:'Ranger'})
 checkAttribution([a,b],scene,new Set())
 assert.equal(a.speaker,'Ranger')
 assert.equal(b.speaker,undefined)
 assert.equal(b.speakerSuggestion,'Ranger')
 assert.equal(scene.summary,'')
 const c=line('はいっ!','Yes!',{index:3,speaker:'Ranger'})
 checkAttribution([a,c],scene,new Set([3]))
 assert.equal(c.speaker,'Ranger')
})
test('impact localization requires two crop reads and an agreeing full page location',()=>{
 const raw='bottom right|バババババ|BANG|firing'
 assert.equal(impact('ばばばば','バババ！',raw,.8,.9),'BANG!')
 assert.equal(impact('ばばばば','バババ！',raw,.1,.9),undefined)
 assert.equal(impact('ばばばば','バババ！',raw.replace('BANG','NONE'),.8,.9),undefined)
 assert.equal(impact('ガガガ','バババ！',raw,.8,.9),undefined)
})
test('intent complements respect quoted terms, lexical context and corrections',()=>{
 const a=line('「狐」の意図がわからない','I do not get the true meaning of "fox".')
 const b=line('「狐」という言葉の意味','The meaning of "fox".')
 const c={...a,corrected:true}
 editPage([a,b,c],[],{},reading)
 assert.equal(a.en,'I do not get what Fox is after.')
 assert.equal(b.en,'The meaning of "fox".')
 assert.equal(c.en,'I do not get the true meaning of "fox".')
})

import {reconcileColumns} from '../lib/reread.mjs'
test('a passive revision cannot discard the affected group in both clauses',()=>{
 const a=line('兵士たち','The soldiers')
 const b=line('復活させられない',"If buried, the wizard can't easily resurrect!",{draft:"If we bury them, the wizard can't resurrect easily!"})
 editPage([a,b],[],{},reading)
 assert.equal(b.en,"If we bury them, the wizard can't resurrect them easily!")
 assert.ok(b.flags.includes('Reviewer lost object'))
})
test('column reconciliation demands independent support for each change',()=>{
 const b={jp:'計画を立てる前に話すのは本に大切なことです',ocrScore:.9}
 const full=Array.from({length:3},()=>({jp:'計画を立てる前に話すのは本に大切なことです',ocrScore:.96}))
 const tails=[{jp:'実に大切なことです。',ocrScore:.98},{jp:'実に大切なことです',ocrScore:.96}]
 assert.equal(reconcileColumns(b,full,tails),'計画を立てる前に話すのは実に大切なことです')
 assert.equal(reconcileColumns(b,full,[tails[0],{...tails[1],truncated:true}]),undefined)
 assert.equal(reconcileColumns(b,full,[tails[0],{...tails[1],jp:'本に大切なことです'}]),undefined)
})

test('recover a lost named technique only from an unambiguous earlier label',()=>{
 const a=line('雷撃','Thunder Strike!')
 const b=line('【雷撃】を覚えた','I learned it.',{draft:'I learned 【Bolt】.',proposal:'I learned it.'})
 for(const history of [[],[a,line('雷撃','Lightning')]]){
   const other={...b}
   editPage([other],history,{},reading)
   assert.equal(other.en,'I learned it.')
 }
 editPage([b],[a],{},reading)
 assert.equal(b.en,'I learned Thunder Strike.')
})

test('keep natural wrap points without changing cries or approved wording',()=>{
 const a=line('いろいろ','These items\u2014including the red one\u2014are new.')
 const b=line('わっ','Whoa\u2014!?')
 const c={...a,corrected:true}
 editPage([a,b,c],[],{},reading)
 assert.equal(a.en,'These items, including the red one, are new.')
 assert.equal(b.en,'Whoa\u2014!?')
 assert.ok(c.en.includes('\u2014'))
})

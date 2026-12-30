import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {joinFragments} from '../lib/regions.mjs'
import {adjectiveReading,subjectReadings,contractedNegatives} from '../lib/translator.mjs'

test('colloquial forms require unambiguous dictionary evidence and respect the glossary',()=>{
 assert.equal(adjectiveReading('すげぇ！うめぇ！'),'すごい！うまい！')
 assert.equal(adjectiveReading('でけぇ城'),'でかい城')
 assert.equal(adjectiveReading('おめぇ、あれぇ、食べてぇ、知らねぇ'),'おめぇ、あれぇ、食べてぇ、知らねぇ')
 assert.equal(adjectiveReading('でけぇ城',{'でけぇ城':'Castle'}),'でけぇ城')
})

test('vertical pause marks distinguish a short reaction from an isolated effect',()=>{
 const page=createCanvas(500,500),ctx=page.getContext('2d')
 ctx.fillStyle='white';ctx.fillRect(0,0,500,500)
 const box={x:170,y:240,w:60,h:105,extra:true}
 const read=()=>joinFragments([{...box}],page)[0]
 assert.equal(read().extra,true)
 ctx.fillStyle='black'
 for(let i=0;i<6;i++)ctx.fillRect(196,220-i*16,8,8)
 assert.equal(read().extra,false)
 ctx.fillRect(180,140,40,90)
 assert.equal(read().extra,true)
})

import {Story} from '../lib/story.mjs'
test('a recovered pause stays readable without shifting the preceding context',()=>{
 const s=Object.assign(Object.create(Story.prototype),{pages:[],reviews:new Map(),terms:new Map(),runPages:[]})
 s.commit('a',[{jp:'おはよう',en:'Morning',on:true,index:0}])
 const before=s.history('c',[])
 s.commit('b',[{jp:'え!?',en:'Huh?!',on:true,index:0,afterPause:true}])
 assert.equal(s.pages[1].lines[0].en,'Huh?!')
 assert.deepEqual(s.history('c',[]),before)
})

test('use matching subject spellings only when prior evidence agrees',()=>{
 assert.deepEqual(subjectReadings(['ミーナが'],['ミーナは → Mīna','ミーナさん → Mina'],{}),[])
 const first='サクラはどうした → What happened to Sakura?'
 const next=['サクラが来た']
 assert.deepEqual(subjectReadings(next,[first],{}),['サクラ = Sakura'])
 assert.deepEqual(subjectReadings(next,[first],{'サクラ':'Cherry'}),[])
 assert.deepEqual(subjectReadings(next,['サクラはどうした → Where is Mari?'],{}),[])
 assert.deepEqual(subjectReadings(['サクラソウは'],[first],{}),[])
 assert.deepEqual(subjectReadings(['ユウキが'],['ユウキは → Yuuki','ユウキは → Yūki'],{}),['ユウキ = Yuuki'])
})

test('contracted negative predicates keep their polarity',()=>{
 assert.deepEqual(contractedNegatives('ここじゃ勝てねぇぞ'),[['じゃ勝てねぇ','では勝てない']])
 assert.deepEqual(contractedNegatives('行っちゃいけねぇ！'),[['ちゃいけねぇ','てはいけない']])
 assert.deepEqual(contractedNegatives('ねぇ、待ってくれるよねぇ？'),[])
})

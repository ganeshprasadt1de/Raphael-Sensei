import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {readerContext,evidence,alignDialogue,relevantDialogue,retention} from '../lib/reader-context.mjs'

const first={archive:'one',chapter:'first',ordinal:1}
const next={...first,chapter:'next',ordinal:1.5}
const line='ユキコは → Yukiko'
const page={id:'a',lines:[line]}
test('expiry rolls forward on reread and survives restarts',t=>{
 assert.equal(retention,604800000)
 const dir=mkdtempSync(path.join(tmpdir(),'reader-history-'))
 const file=path.join(dir,'cache.sqlite')
 let clock=100,db=readerContext(file,()=>clock)
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
 db.record(first,page)
 clock+=retention-1
 db.touch(first.archive)
 db.close()
 clock+=retention-1
 db=readerContext(file,()=>clock)
 assert.deepEqual(db.prior(next),[line])
 clock+=retention
 db.touch(first.archive)
 assert.deepEqual(db.prior(next),[])
 db.expire()
 assert.deepEqual(db.prior(next),[])
})
test('chapter order, different readers and repeated pages stay separate',t=>{
 const db=readerContext(':memory:')
 t.after(()=>db.close())
 db.record(first,page)
 db.record(first,page)
 db.record({...next,ordinal:3},{id:'b',lines:['later']})
 assert.deepEqual(db.prior(first),[])
 assert.deepEqual(db.prior({...next,ordinal:null}),[])
 assert.deepEqual(db.prior({...next,archive:'another'}),[])
 assert.deepEqual(db.prior(next),[line])
})
test('context retains clean dialogue only and retrieves matching subjects',()=>{
 const b={on:true,jp:'ユキコは',en:'Yukiko',ocrScore:.99}
 const saved=evidence('a',[b,{...b,flags:['Review']},{...b,sound:true},{...b,ocrScore:.3},{...b,truncated:true}])
 assert.deepEqual(saved,page)
 assert.deepEqual(relevantDialogue([{jp:'ユキコが帰る'}],saved.lines),[line])
 assert.deepEqual(relevantDialogue([{jp:'カズキが帰る'}],saved.lines),[])
 assert.deepEqual(relevantDialogue([{jp:'ユキコが帰る',approved:'Back'}],saved.lines),[])
})

test('only the matching name can change and a correction never reinforces itself',()=>{
 const history=['ミレナさんは → Milena is here','ミレナちゃん → Milena']
 const b={on:true,ocrScore:.99,jp:'ミレナが来た',en:'Mirena came here.'}
 for(const past of [history.slice(0,1),[history[0],history[0]],[...history,'ミレナさん → Mirena','ミレナは → Mirena']]){
   const line={...b}
   alignDialogue([line],past,{})
   assert.deepEqual(line,b)
 }
 const fixed={...b}
 alignDialogue([fixed],history,{'ミレナ':'Mirena'})
 assert.deepEqual(fixed,b)
 alignDialogue([fixed],history,{})
 assert.equal(fixed.en,'Milena came here.')
 assert.equal(evidence('a',[fixed]).lines[0],b.jp+' → '+b.en)
})

test('an unrelated loanword does not displace a confirmed subject or change the sentence',()=>{
 const b={on:true,ocrScore:.98,jp:'カールはスーパーに行った',en:'Kara went to the supermarket.'}
 alignDialogue([b],['カールさんは → Karu was there','カール君 → Karu'],{})
 assert.equal(b.en,'Karu went to the supermarket.')
})

test('a different series does not renew an old one or restore its expired pages',t=>{
 let clock=10
 const db=readerContext(':memory:',()=>clock)
 t.after(()=>db.close())
 db.record(first,page)
 clock+=retention-2
 db.record({...first,archive:'another'},page)
 clock+=2
 db.record(first,{id:'b',lines:['アキラは → Akira']})
 assert.deepEqual(db.prior(next),['アキラは → Akira'])
 assert.deepEqual(db.prior({...next,archive:'another'}),[line])
})

import fs from 'node:fs'
import vm from 'node:vm'
test('cached rereads renew the same series across tabs and restarts, excluding private tabs',async()=>{
 const saved={},requests=[]
 const worker=()=>{
   const api={tabs:{onRemoved:{addListener(){}}},runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(){}}},
     storage:{local:{get:async k=>({[k]:saved[k]}),set:async data=>Object.assign(saved,data)},
       session:{get:async()=>({config:{link:'http://127.0.0.1:47836/#'+'a'.repeat(32)}}),set:async()=>{}}}}
   const env=vm.createContext({chrome:api,URL,URLSearchParams,TextEncoder,AbortSignal,crypto,Blob,IDBKeyRange:{bound(){}},indexedDB:{open:()=>({})},
     fetch:async url=>{
       if(url.startsWith('data:'))return new Response('png')
       requests.push(new URL(url).searchParams.get('touch'))
       return Response.json({ok:true})
     }})
   vm.runInContext(fs.readFileSync('extension/background.js','utf8')+
     '\nstore=async()=>({openKeyCursor:()=>({}),get:()=>({result:{image:"cached"},set onsuccess(fn){fn()}})})',env)
   return env
 }
 async function page(tab,series,url,incognito=false){
   const r=await worker().translate({chapter:'/chapter/1',options:{series,mode:'instant'},data:'data:image/png;base64,QQ=='},{tab:{id:tab,url,incognito}})
   assert.equal(r.cached,true)
 }
 await page(1,'Series','https://example.org')
 await page(2,'Ｓeries','https://example.org')
 await page(1,'Series','https://example.com')
 await page(1,'Other','https://example.org')
 await page(3,'Series','https://example.org',true)
 assert.equal(requests.length,4)
 assert.match(requests[0],/^[a-f0-9]{64}$/)
 assert.equal(requests[1],requests[0])
 assert.equal(new Set(requests).size,3)
})
test('a direct address settles a phonetic variant only with independent support',()=>{
 const line={on:true,ocrScore:.99,jp:'カルマは来た',en:'Kalma came.'}
 const prior=['カルマ…まだか → Karma... not yet?', 'カルマの家 → House of Karuma']
 const b={...line}
 alignDialogue([b],prior,{})
 assert.equal(b.en,'Karma came.')
 assert.equal(b.localText,line.en)
 for(const history of [[prior[0]], [...prior,'カルマさん → Kalma'],['カルマ… → Camera','カルマは → Camera']]){
   const item={...line}
   alignDialogue([item],history,{})
   assert.deepEqual(item,line)
 }
})
test('the first reliable address survives a mode change without leaking into earlier chapters',t=>{
 const db=readerContext(':memory:')
 t.after(()=>db.close())
 db.record(first,{id:'x',lines:['カルマ…来たか → Kalma... are you here?']})
 db.record(first,{id:'x',lines:['カルマ…来たか → Karman... are you here?']})
 assert.deepEqual(db.spellings(next),{'カルマ':'Kalma'})
 assert.deepEqual(db.spellings({...first,ordinal:0}),{})
 assert.deepEqual(db.spellings({...first,archive:'another'}),{})
 for(const variant of ['Karman','Krama','Karuma']){
   const b={on:true,ocrScore:.99,jp:'カルマはここだ',en:variant+' is here.'}
   alignDialogue([b],[],{},[],db.spellings(first))
   assert.equal(b.en,'Kalma is here.')
 }
})
test('desktop pages respect previous direct addresses and protected names',()=>{
 const earlier=[{jp:'カルマさん',en:'Kalma',nameEvidence:true}]
 const b={on:true,ocrScore:1,jp:'カルマが来た',en:'Karma arrived.'}
 for(const skip of [{corrected:true},{approved:'Karma'},{sourceEdited:true},{ocrScore:.8},{extra:true},{localText:'Original'}]){
   const page={...b,...skip}
   alignDialogue([page],[],{},earlier)
   assert.equal(page.en,b.en)
 }
 alignDialogue([b],[],{'カルマ':'Karma'},earlier)
 assert.equal(b.en,'Karma arrived.')
 alignDialogue([b],[],{},earlier)
 assert.equal(b.en,'Kalma arrived.')
})
test('expiry and ambiguous evidence protect subsequent series reads',t=>{
 let clock=30
 const db=readerContext(':memory:',()=>clock)
 t.after(()=>db.close())
 db.record(first,{id:'a',lines:['カルマさん → Kalma and Karma','メルカさん → Hello']})
 assert.deepEqual(db.spellings(next),{})
 db.record(first,{id:'b',lines:['カルマさん → Kalma']})
 clock+=retention
 assert.deepEqual(db.spellings(next),{})
 db.record(next,{id:'c',lines:['カルマさん → Karma']})
 assert.deepEqual(db.spellings(next),{'カルマ':'Karma'})
})
test('a job title preserves the adjacent kana reading across vowel loss and transposition',()=>{
 for(const word of ['Meru','Meura','Meraa']){
   const b={on:true,ocrScore:1,jp:'メルア部長の仕事',en:'Director '+word+' is busy.'}
   alignDialogue([b],[],{})
   assert.equal(b.en,'Director Merua is busy.')
 }
 const other={on:true,ocrScore:1,jp:'メルア部長',en:'Director Smith'}
 alignDialogue([other],[],{})
 assert.equal(other.en,'Director Smith')
})
test('an immediate repetition respects the first direct answer and saved spellings',()=>{
 const page=()=>[['君は？','And you?'],['メルア','Merua'],['はいメルア','Yes, Melua.']].map(([jp,en])=>({jp,en,on:true,ocrScore:1}))
 const lines=page()
 alignDialogue(lines,[],{})
 assert.equal(lines[2].en,'Yes, Merua.')
 const saved=page()
 alignDialogue(saved,[],{},[],{'メルア':'Melua'})
 assert.equal(saved[1].en,'Melua')
 const weak=page()
 weak[1].ocrScore=.6
 alignDialogue(weak,[],{})
 assert.equal(weak[2].en,'Yes, Melua.')
})
test('a short answer requires both a question and a repeated name',t=>{
 const db=readerContext(':memory:')
 t.after(()=>db.close())
 const lines=['あなたは？ → And you?', 'メルア → Merua.', 'メルアさんは？ → What about you?']
 db.record(first,{id:'partial',lines:lines.slice(0,2)})
 assert.deepEqual(db.spellings(first),{})
 db.record(first,{id:'complete',lines})
 assert.deepEqual(db.spellings(first),{'メルア':'Merua'})
})
test('filtering weak OCR does not discard a separately verified name answer',t=>{
 const db=readerContext(':memory:')
 t.after(()=>db.close())
 const data=[['君は？','And you?',1],['メルア','Merua',1],['ああメルアン','Ah, Meruan.',.84]]
 const saved=evidence('first',data.map(([jp,en,ocrScore])=>({jp,en,ocrScore,on:true})))
 assert.equal(saved.lines.length,2)
 db.record(first,saved)
 db.record(first,{id:'later',lines:['メルアさん → Melua']})
 assert.deepEqual(db.spellings(first),{'メルア':'Merua'})
})

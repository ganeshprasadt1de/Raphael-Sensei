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

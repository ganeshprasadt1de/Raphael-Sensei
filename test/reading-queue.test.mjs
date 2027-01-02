import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'

test('a same document chapter change uses the current tab for bookmarks and reads',async()=>{
 const state={},saved=[],origin='https://example.org',first='/series/a/chapter/2',next='/series/a/chapter/10'
 const sender={url:origin+first,frameId:0,tab:{id:3,url:origin+next}}
 const session={config:{local:true,revisit:true,link:'http://127.0.0.1:47836/#'+'a'.repeat(32)},
   'reading:3':{origin,routes:[next],options:{series:'Series'}}}
 const browser={runtime:{onMessage:{addListener(){}}},tabs:{onRemoved:{addListener(){}}},
   storage:{local:{get:async()=>state,set:async data=>Object.assign(state,data),remove:async key=>delete state[key]},
     session:{get:async()=>session}}}
 const env=vm.createContext({browser,URL,crypto,TextEncoder,indexedDB:{open:()=>({})},AbortSignal,fetch:async(url,init)=>{
   saved.push(JSON.parse(init.body));return Response.json({ok:true})
 }})
 vm.runInContext(fs.readFileSync('extension/background.js','utf8'),env)
 const bookmark=chapter=>env.handle({kind:'bookmark',chapter,series:'Series'},sender)
 const read=(chapter,revisit=false)=>env.handle({kind:'read',chapter,revisit},sender)
 const key=await env.positionKey(new URL(origin+next),'Series')
 state[key]={through:4}
 assert.equal((await bookmark(next)).through,4)
 assert.equal((await bookmark(first)).key,undefined)
 assert.equal((await read(next,true)).ok,true)
 assert.equal(state[key].through,4)
 assert.equal((await read(next)).ok,true)
 assert.equal(state[key],undefined)
 assert.equal((await read(first)).ok,false)
 for(const change of [{frameId:1},{tab:{...sender.tab,incognito:true}},{url:'https://other.example'+first}]){
   const from={...sender,...change}
   assert.equal((await env.handle({kind:'bookmark',chapter:next,series:'Series'},from)).key,undefined)
   assert.equal((await env.handle({kind:'read',chapter:next},from)).ok,false)
 }
 assert.deepEqual(saved.map(r=>[r.chapter,!!r.revisit]),[['10',true],['10',false]])
})

test('invalid chapter links cannot block the next completed read',async()=>{
 const saved=[],state={}
 const chrome={runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(){}}},
   tabs:{onRemoved:{addListener(){}}},
   storage:{local:{get:async()=>state,set:async data=>Object.assign(state,data),remove:async key=>delete state[key]},
     session:{get:async()=>({config:{local:true,link:'http://127.0.0.1:47836/#'+'a'.repeat(32)}})}}}
 const env=vm.createContext({chrome,URL,crypto,TextEncoder,indexedDB:{open:()=>({})},AbortSignal,fetch:async(url,init)=>{
   const {chapter}=JSON.parse(init.body)
   if(chapter!=='2.5')return Response.json({error:'Invalid reading entry.'},{status:400})
   saved.push(chapter)
   return Response.json({ok:true})
 }})
 vm.runInContext(fs.readFileSync('extension/background.js','utf8'),env)
 const read=route=>{
   env.readPlan=async()=>({origin:'https://example.org',routes:[route],options:{series:'Series'}})
   return env.handle({kind:'read',chapter:route},{tab:{id:3,url:'https://example.org'+route}})
 }
 for(const route of ['/read?chapter=preview','/ch/1234567890','/read?ch=1.123456789']){
   await read(route)
 }
 await read('/read?chapter=2.5')
 assert.deepEqual(saved,['2.5'])
 assert.equal(state.pendingReads,undefined)
})

test('a late retry preserves a newer read and respects manual corrections',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reader-progress-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const source=fs.readFileSync('lib/phone.mjs','utf8')
 const env=vm.createContext({root:dir,fs,path,process,Buffer,idFor:()=> 'series',regular:fs.existsSync})
 vm.runInContext(source.slice(source.indexOf('function fail('),source.indexOf('async function upload(')),env)
 const file=path.join(dir,'runtime','extension-library','series.json')
 const read=()=>JSON.parse(fs.readFileSync(file))
 const start=Date.now()-60000
 const save=(chapter,time,revisit=false)=>env.saveReading(Object.assign([Buffer.from(JSON.stringify({series:'Sample',site:'example.org',chapter,revisit}))],{headers:{'x-raphael-read-at':String(time)}}))
 await save('5',start+5000)
 await save('4',start)
 assert.equal(read().chapter,'5')
 assert.equal(read().readAt,new Date(start+5000).toISOString())
 await save('3',start+10000)
 assert.equal(read().chapter,'3')
 assert.equal(read().highest,'5')
 fs.writeFileSync(file,JSON.stringify({...read(),chapter:'2',highest:'2',editedAt:new Date(start+20000).toISOString()}))
 await save('5',start+15000)
 assert.equal(read().chapter,'2')
 assert.equal(read().highest,'2')
 await save('3.5',start+30000)
 assert.equal(read().chapter,'3.5')
 await save('10',start+31000)
 assert.deepEqual([read().chapter,read().highest],['10','10'])
 await save('13',start+32000,true)
 assert.deepEqual([read().chapter,read().highest],['10','10'])
 await save('13',start+33000)
 assert.deepEqual([read().chapter,read().highest],['13','13'])
 await save('11',start+34000,true)
 assert.deepEqual([read().chapter,read().highest],['11','13'])
 await save('12',start+33500,true)
 assert.deepEqual([read().chapter,read().highest],['11','13'])
 await save('13',start+35000,true)
 assert.deepEqual([read().chapter,read().highest],['13','13'])
 await save('11',start+36000)
 assert.deepEqual([read().chapter,read().highest],['11','13'])
})
import os from 'node:os'
import path from 'node:path'
test('a blocked laptop cannot delay the next browser save or erase it on acknowledgement',async()=>{
 const state={},config={local:true,revisit:true,link:'http://127.0.0.1:47836/#'+'a'.repeat(32)}
 const area={get:async()=>structuredClone(state),set:async data=>Object.assign(state,structuredClone(data)),remove:async key=>delete state[key]}
 const chrome={runtime:{onMessage:{addListener(){}}},tabs:{onRemoved:{addListener(){}}},storage:{local:area,session:{get:async()=>({config})}}}
 let release,seen
 const held=new Promise(resolve=>release=resolve),sent=new Promise(resolve=>seen=resolve),delivered=[]
 const env=vm.createContext({chrome,URL,indexedDB:{open:()=>({})},AbortSignal,fetch:async(url,init)=>{
   delivered.push(JSON.parse(init.body).chapter)
   if(delivered.length===1){seen();await held}
   return Response.json({ok:true})
 }})
 vm.runInContext(fs.readFileSync('extension/background.js','utf8'),env)
 const save=chapter=>env.syncReads({series:'A',site:'example.org',chapter})
 const first=save('10')
 await sent
 const next=save('13')
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(state.pendingReads.map(r=>r.entry.chapter),['10','13'])
 release()
 await Promise.all([first,next])
 assert.deepEqual(delivered,['10','13'])
 assert.equal(state.pendingReads,undefined)
 assert.equal(env.sameSeries('https://example.org','/series/book/chapter/13','/series/book/chapter/11'),true)
 assert.equal(env.sameSeries('https://example.org','/series/book/chapter/13','/series/other/chapter/11'),false)
 assert.equal(env.sameSeries('https://example.org','/chapter/13','/chapter/11'),false)
})

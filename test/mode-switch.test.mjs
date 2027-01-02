import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import childProcess from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {EventEmitter} from 'node:events'
import {overlays} from '../lib/overlay.mjs'
import '../lib/lettering.js'
import {joinFragments} from '../lib/regions.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {pageOCR} from '../lib/headings.mjs'

test('mode changes reach the active reader before preference storage completes',async()=>{
 const nodes=new Map(),events={},messages=[],saved=[]
 const create=()=>({append(){},value:'',getAttribute:()=> 'true',setAttribute(){},checkValidity:()=>true})
 const document={createElement:create,addEventListener:(key,handler)=>events[key]=handler,
   getElementById(id){if(!nodes.has(id))nodes.set(id,create());return nodes.get(id)},
   querySelector:()=>radio}
 const radio={value:'instant'}
 const gate=Promise.withResolvers()
 const chrome={runtime:{getManifest:()=>({})},storage:{session:{get:()=>new Promise(()=>{})},
   local:{set:({prefs})=>{saved.push(prefs.mode);return gate.promise}}},
   tabs:{sendMessage:async(id,msg)=>{messages.push([id,msg.action,msg.options.mode,msg.options.series]);return {enabled:true}}}}
 const env=vm.createContext({chrome,document})
 vm.runInContext(fs.readFileSync('extension/popup.js','utf8')+'\ntab={id:17}',env)
 document.getElementById('series').value='Sample'
 const changes=['fast','quality','instant'].map(value=>{
   radio.value=value
   return events.change({target:radio})
 })
 assert.deepEqual(saved,['fast','quality','instant'])
 assert.deepEqual(messages,saved.map(value=>[17,'start',value,'Sample']))
 gate.resolve()
 await Promise.all(changes)
})

test('switches discard old tickets, including uploads finishing late, and isolate tabs',async()=>{
 const posted=Promise.withResolvers(),release=Promise.withResolvers(),poll=Promise.withResolvers()
 const cancelled=[],waiting=Promise.withResolvers()
 const chrome={runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(){}}},
   tabs:{onRemoved:{addListener(){}}},permissions:{contains:async()=>true},
   storage:{local:{get:async()=>({})},session:{set:async()=>{},get:async()=>({config:{link:'http://127.0.0.1:47836/#'+'a'.repeat(32)}})}}}
 const env=vm.createContext({chrome,Blob,crypto,URL,URLSearchParams,TextEncoder,AbortSignal,
   indexedDB:{open:()=>({})},IDBKeyRange:{bound(){}},fetch:async(url,init)=>{
     const q=new URL(url).searchParams
     if(q.has('cancel')){cancelled.push(q.get('cancel'));return Response.json({ok:true})}
     if(init.method==='POST'){
       const id=await init.body.text()
       if(id==='late'){posted.resolve();await release.promise}
       return Response.json({id},{status:202})
     }
     if(init.method==='GET'){
       if(q.get('id')==='first')waiting.resolve()
       if(q.get('id')!=='new')await poll.promise
       return Response.json({empty:true})
     }
     return new Response(new URL(url).pathname.slice(1),{headers:{'Content-Type':'image/png'}})
   }})
 vm.runInContext(fs.readFileSync('extension/background.js','utf8')+
   '\nstore=async()=>({openKeyCursor:()=>({}),get:()=>({set onsuccess(fn){fn()}})})',env)
 const sender=id=>({tab:{id,url:'https://example.com/read'}})
 const page=(name,id=1,mode='instant')=>env.handle({kind:'page',options:{mode,series:'Sample'},src:'https://example.com/'+name},sender(id))
 const first=page('first'),other=page('other',2)
 await waiting.promise
 const late=page('late')
 await posted.promise
 await env.handle({kind:'chapter'},sender(1))
 assert.equal((await page('new',1,'fast')).empty,true)
 release.resolve()
 assert.equal((await late).cancelled,true)
 poll.resolve()
 assert.equal((await first).cancelled,true)
 assert.equal((await other).empty,true)
 assert.deepEqual(cancelled,['first','late'])
})


test('cancel removes queued pages and disconnects only a fully retired batch',async t=>{
 const workers=[]
 const mock=t.mock.method(childProcess,'fork',()=>{
   const child=new EventEmitter()
   child.stderr=new EventEmitter()
   child.connected=true
   child.disconnect=()=>{child.connected=false;queueMicrotask(()=>child.emit('exit'))}
   child.send=files=>child.files=files
   workers.push(child)
   return child
 })
 syncBuiltinESMExports()
 const server=overlays()
 t.after(()=>{server.close();mock.mock.restore();syncBuiltinESMExports()})
 const post=async query=>{
   const bytes=Buffer.from('89504e470d0a1a0a','hex')
   const req={method:'POST',headers:{'content-length':bytes.length},resume(){},async *[Symbol.asyncIterator](){yield bytes}}
   return server.route(req,{},new URL('http://localhost/api/overlay?'+query),(_,body)=>body)
 }
 const add=()=>post('mode=quality&series=Example&ticket=1').then(r=>r.id)
 const cancel=id=>post('cancel='+id)
 const first=await add(),second=await add(),third=await add(),last=await add()
 const poll=server.route({method:'GET'},{},new URL('http://localhost/api/overlay?id='+second),(_,body)=>body)
 await cancel(second)
 assert.equal((await poll).cancelled,true)
 assert.equal(workers[0].connected,true)
 await cancel(first)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(workers.length,2)
 const active=workers[1]
 active.emit('message',{ready:true})
 assert.equal(active.files.length,2)
 assert.ok(active.files.every(file=>file.includes(third)||file.includes(last)))
 await cancel(third)
 assert.equal(active.connected,true)
 await cancel(last)
 assert.equal(active.connected,false)
 await new Promise(resolve=>setImmediate(resolve))
})

test('a late done message cannot return a disconnected worker to a new reader',async t=>{
 const workers=[]
 const mock=t.mock.method(childProcess,'fork',()=>{
   const child=new EventEmitter()
   child.stderr=new EventEmitter()
   child.connected=true
   child.disconnect=()=>{child.connected=false}
   child.send=()=>{assert.equal(child.connected,true)}
   workers.push(child)
   return child
 })
 syncBuiltinESMExports()
 const server=overlays()
 t.after(()=>{server.close();mock.mock.restore();syncBuiltinESMExports()})
 const post=query=>{
   const bytes=Buffer.from('89504e470d0a1a0a','hex')
   const req={method:'POST',headers:{'content-length':bytes.length},resume(){},async *[Symbol.asyncIterator](){yield bytes}}
   return server.route(req,{},new URL('http://localhost/api/overlay?'+query),(_,body)=>body)
 }
 const start=()=>post('mode=instant&series=Example&ticket=1')
 const first=await start()
 const old=workers[0]
 old.emit('message',{ready:true})
 await post('cancel='+first.id)
 await start()
 old.emit('message',{done:true})
 await new Promise(resolve=>setImmediate(resolve))
 old.emit('exit')
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(workers.length,2)
 workers[1].emit('message',{ready:true})
 workers[1].emit('exit')
})

test('a short reply can wrap its pauses inside a narrow balloon',()=>{
 const ctx={measureText:s=>({width:s.length*50})}
 for(const en of ['…Oh…','...Oh...']){
   const b={en,box:{w:32,h:120},style:'dialogue'}
   const fit=globalThis.MangaLetter.fit(ctx,b,1)
   assert.equal(fit.rows.join(''),en.toUpperCase())
   assert.ok(fit.size>=24)
   assert.equal(fit.rows.length,3)
   b.box.w=260
   assert.deepEqual(globalThis.MangaLetter.fit(ctx,b,1).rows,[en.toUpperCase()])
 }
})

test('the English renderer measures drawable quotes and preserves the editable text',()=>{
 const ctx={measureText:s=>({width:s.length*50})}
 for(const en of ['「Wait!」','『Wait!』']){
   const b={en,box:{w:240,h:100},style:'dialogue'}
   assert.deepEqual(globalThis.MangaLetter.fit(ctx,b,1).rows,['“WAIT!”'])
   assert.equal(b.en,en)
 }
})

test('aligned vertical display text requires ink across gaps and cannot overlap dialogue',()=>{
 const page=createCanvas(400,600),ctx=page.getContext('2d')
 ctx.fillStyle='black';ctx.fillRect(0,0,400,600)
 ctx.fillStyle='white'
 for(let y=20;y<290;y+=10)ctx.fillRect(100,y,24,4)
 const parts=[20,110,200].map(y=>({x:100,y,w:24,h:70,extra:true}))
 assert.equal(joinFragments(parts,page)[0].joined,3)
 const other={x:95,y:95,w:50,h:10,extra:false}
 assert.equal(joinFragments([...parts,other],page).length,4)
 ctx.fillRect(80,87,70,30)
 assert.equal(joinFragments(parts,page).length,3)
})

test('a long display column uses one OCR batch and keeps bottom character offsets',async()=>{
 const b={x:22,y:12,w:30,h:330,readCut:180}
 let calls=0
 await pageOCR(null,[b],{ocr:async(_,parts)=>{
   calls++
   assert.deepEqual(parts.map(p=>[p.y,p.h]),[[12,168],[180,162]])
   Object.assign(parts[0],{jp:'昨日',ocrScore:.9})
   Object.assign(parts[1],{jp:'の空',ocrScore:.85,ocrAlternatives:[['の','空','穴']]})
 }})
 assert.equal(calls,1)
 assert.equal(b.jp,'昨日の空')
 assert.equal(b.ocrScore,.85)
 assert.equal(b.ocrAlternatives[0][0],'昨日の')
})

import path from 'node:path'
test('Instant keeps one worker but releases only the departing tab chapter',async t=>{
 const directories=[],workers=[],layouts=[],backends=[]
 const mock=t.mock.method(childProcess,'fork',()=>{
   const child=new EventEmitter()
   workers.push(child)
   child.stderr=new EventEmitter()
   child.connected=true
   child.disconnect=()=>{child.connected=false;queueMicrotask(()=>child.emit('exit'))}
   child.send=files=>{
     const [file]=files
     layouts.push(files.layoutBook)
     backends.push(files.layoutNpu)
     directories.push(path.dirname(path.dirname(file)))
     child.emit('message',{name:path.parse(file).name+'-page'})
     child.emit('message',{done:true})
   }
   queueMicrotask(()=>child.emit('message',{ready:true,npuPortraits:true}))
   return child
 })
 syncBuiltinESMExports()
 const server=overlays()
 t.after(()=>{server.close();mock.mock.restore();syncBuiltinESMExports()})
 const page=async(reader,chapter,mode='instant')=>{
   const bytes=Buffer.from('89504e470d0a1a0a','hex')
   const req={method:'POST',headers:{'content-length':bytes.length},async *[Symbol.asyncIterator](){yield bytes}}
   const url=new URL('http://localhost/api/overlay?mode=instant&series=Book&reader='+reader.repeat(32)+'&chapter='+chapter.repeat(64))
   url.searchParams.set('mode',mode)
   const result=await server.route(req,{},url,(_,body)=>body)
   assert.equal(result.empty,true)
 }
 await page('a','1')
 await page('b','1')
 await page('a','1')
 assert.equal(directories[2],directories[0])
 assert.notEqual(directories[1],directories[0])
 await page('a','2')
 assert.equal(workers.length,1)
 assert.equal(fs.existsSync(directories[0]),false)
 assert.ok(fs.existsSync(directories[1]))
 assert.ok(fs.existsSync(directories[3]))
 await page('a','2','quality')
 await page('a','2','fast')
 await page('a','2')
 await page('b','2')
 await page('a','3')
 const book=path.basename(directories[4])
 assert.deepEqual(layouts.slice(4),[undefined,book,book,undefined,undefined])
 assert.deepEqual(backends.slice(4),[undefined,true,true,undefined,undefined])
 assert.equal(fs.existsSync(directories[4]),false)
})

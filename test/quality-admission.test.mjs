import {numberedPrompt,parseReview,applyReview} from '../lib/review.mjs'
import {orderBatch} from '../lib/overlay.mjs'
import {linkBatch,resolveSpeakers,voiceExamples} from '../lib/characters.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'

// Exercise the actual extension handler with the first download held back.
for(const mode of ['quality','instant'])test(mode+' preserves reader order but admits the next page during inference',async()=>{
 const gate=Promise.withResolvers(),poll=Promise.withResolvers(),second=Promise.withResolvers()
 const posts=[],readers=[],session={config:{link:'http://127.0.0.1:47836/#'+'a'.repeat(32)}}
 const api={tabs:{onRemoved:{addListener(){}}},runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(){}}},
   storage:{local:{get:async()=>({})},session:{get:async key=>({[key]:session[key]}),set:async value=>Object.assign(session,value)}},
   permissions:{contains:async()=>true}}
 const src=fs.readFileSync(new URL('../extension/background.js',import.meta.url),'utf8')
 const env=vm.createContext({chrome:api,URL,URLSearchParams,TextEncoder,AbortSignal,crypto,IDBKeyRange:{bound(){}},indexedDB:{open:()=>({})},
   fetch:async(url,init)=>{
     url=String(url)
     if(init.method==='POST'){
       readers.push(new URL(url).searchParams.get('reader'))
       posts.push(await init.body.text())
       return Response.json({id:posts.length},{status:202})
     }
     if(init.method==='GET'){
       if(url.endsWith('id=1'))await poll.promise
       return Response.json({empty:true})
     }
     if(url.endsWith('1'))await gate.promise
     else second.resolve()
     return new Response(url.slice(-1),{headers:{'Content-Type':'image/png'}})
   }})
 vm.runInContext(src+'\nstore=async()=>({openKeyCursor:()=>({}),get:()=>({set onsuccess(fn){fn()}})})',env)
 const send=n=>env.translate({options:{mode,series:'Test'},src:'https://example.com/'+n},{tab:{id:3,url:'https://example.com/read'}})
 const first=send(1),next=send(2)
 await second.promise
 assert.deepEqual(posts,[])
 gate.resolve()
 await next
 assert.deepEqual(posts,['1','2'])
 assert.match(session['reader:3'],/^[a-f0-9]{32}$/)
 assert.deepEqual(readers,[session['reader:3'],session['reader:3']])
 poll.resolve()
 await first
})

test('native lazy loading cannot reorder a chapter batch',()=>{
 const batch=[1200,3600,2400].map(position=>({position}))
 orderBatch(batch)
 assert.deepEqual(batch.map(b=>b.position),[1200,2400,3600])
 const legacy=[{position:100},{},{position:50}]
 orderBatch(legacy)
 assert.deepEqual(legacy,[{position:100},{},{position:50}])
})

test('display lettering keeps the translation without teaching an inferred speaker',()=>{
 const caption={index:1,on:true,display:true,jp:'夜の街',en:'City at night',speaker:'Person',speakerId:'portrait',addressee:'Someone'}
 const approved={...caption,index:2}
 resolveSpeakers([caption,approved],new Set([2]))
 assert.equal(caption.en,'City at night')
 assert.equal(caption.speaker,undefined)
 assert.equal(caption.speakerId,undefined)
 assert.equal(caption.addressee,undefined)
 assert.equal(approved.speaker,'Person')
})

test('a caption cannot train a character voice',()=>{
 const b={on:true,display:true,person:{index:0,score:1},jp:'僕は走る',en:'I run.'}
 const page={id:'a',chapter:'one',cast:[{name:'Jun'}],det:{blocks:[b]}}
 assert.equal(voiceExamples([page]).length,0)
 b.display=false
 assert.equal(voiceExamples([page]).length,1)
})

test('portrait evidence survives a batch boundary within a chapter only',()=>{
 const make=(id,chapter)=>({id,chapter,cast:[{key:id,rect:[0,0,50,50],v:[1,0]}],
   det:{blocks:[{on:true,person:{index:0,score:.97}}]}})
 const first=make('a',1),second=make('b',1),other=make('c',2)
 const window=[]
 linkBatch([first],window)
 linkBatch([second,other],window)
 assert.equal(second.cast[0].match,'a')
 assert.equal(other.cast[0].match,undefined)
 linkBatch([make('d',3),make('e',4)],window)
 assert.equal(window.length,4)
 assert.equal(window[0].id,'b')
})

test('crowded reviews request dialogue before cast and still reject omitted lines',()=>{
 const lines=[{jp:'何',en:'What?'},{jp:'今',en:'Now.'}]
 const prompt=numberedPrompt(lines,{glossary:{}})
 assert.ok(prompt.includes('L1|')&&prompt.indexOf('L2|')>prompt.indexOf('L1|'))
 assert.ok(prompt.indexOf('C|')>prompt.indexOf('L2|'))
 assert.throws(()=>applyReview(parseReview('L1|?|What?\nC|Student|Uniform'),lines),/Incorrect line count/)
})

test('a copied review template cannot overwrite the draft or enter history',()=>{
 const lines=[{jp:'誰',en:'Who?',flags:[]}]
 assert.throws(()=>applyReview(parseReview('L1|speaker or ?|English'),lines),/Invalid English/)
 assert.throws(()=>applyReview(parseReview('L1|Boy|spoken English'),lines),/Invalid English/)
 assert.throws(()=>applyReview(parseReview('L1|?|English'),lines),/Invalid English/)
 assert.doesNotMatch(numberedPrompt(lines,{glossary:{}}),/\|spoken English/i)
 const subject={jp:'英語',en:'English',on:true,flags:[]}
 applyReview(parseReview('L1|Student|English'),[subject])
 assert.equal(subject.en,'English')
 assert.equal(lines[0].en,'Who?')
})

test('a late visible image goes before a speculative download',()=>{
 const image=top=>({localName:'img',src:'https://example.com/'+top,complete:false,
   closest:()=>null,getBoundingClientRect:()=>({left:0,right:500,top,bottom:top+900,width:500,height:900})})
 const visible=image(0),ahead=image(900)
 const env={document:{images:[visible,ahead],createElement:()=>({getContext(){}})},
   chrome:{storage:{onChanged:{addListener(){}}},runtime:{onMessage:{addListener(){}}}},innerHeight:800,innerWidth:600,
   getComputedStyle:()=>({visibility:'visible'})}
 const reader=fs.readFileSync(new URL('../extension/reader.js',import.meta.url),'utf8')
 vm.runInNewContext(reader.replace(' let capturing=false',' globalThis.check=(mode,node)=>{options={mode};return aheadOfVisiblePage(node)};let capturing=false'),env)
 for(const mode of ['instant','fast','quality']){
   assert.equal(env.check(mode,ahead),true)
   assert.equal(env.check(mode,visible),false)
 }
 visible.loading='lazy'
 visible.getBoundingClientRect=image(810).getBoundingClientRect
 assert.equal(env.check('instant',ahead),true)
 visible.complete=true
 visible.naturalWidth=0
 assert.equal(env.check('fast',ahead),false)
})

test('copied speaker fields cannot seed identities or relationships',()=>{
 const line={jp:'ありがとう',en:'Thanks.',on:true,flags:[]}
 const scene=applyReview({lines:[[1,'speaker or ?','Thank you.']],
   cast:[['speaker or ?','dark hair'],['Mina','blue dress'],['Speaker','short hair']],
   links:[['speaker or ?','knows','Mina']]},[line])
 assert.equal(line.en,'Thank you.')
 assert.equal(line.speaker,undefined)
 assert.deepEqual(scene.cast,[['Mina','blue dress']])
 assert.deepEqual(scene.links,[])
})

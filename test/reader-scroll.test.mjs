import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {options} from '../lib/overlay.mjs'

test('browser chapters have distinct context keys',()=>{
 const config=id=>options(new URLSearchParams({mode:'fast',series:'Test',chapter:id}))
 assert.notDeepEqual(config('a'.repeat(64)),config('b'.repeat(64)))
 assert.throws(()=>config('../chapter'),{status:400})
})

test('blank and repainted canvases, stale replies and tab shutdown',async()=>{
 const events={},frames=[],jobs=[],badges=new Set()
 let stamp=0,beat
 const node={localName:'canvas',width:560,height:800,isConnected:true,
   closest:()=>null,getBoundingClientRect:()=>({width:560,height:800,left:0,right:560,top:0,bottom:800})}
 const ctx={clearRect(){},drawImage(){},getImageData(){return {data:new Uint32Array([0,stamp])}}}
 const mock={
   chrome:{storage:{onChanged:{addListener(){}}},runtime:{onMessage:{addListener:fn=>events.receive=fn},sendMessage:msg=>{
     if(msg.kind==='bookmark')return Promise.resolve({})
     if(msg.kind==='chapter')return Promise.resolve()
     return new Promise(resolve=>jobs.push(resolve))
   }}},
   document:{querySelectorAll:()=>[node],querySelector:()=>null,title:'Manga Chapter 1',
     documentElement:{append:el=>badges.add(el)},addEventListener(){},removeEventListener(){},
     createElement:()=>({getContext:()=>ctx,toBlob:cb=>cb({size:1}),style:{},dataset:{},
       attachShadow:()=>({append(){}}),setAttribute(){},remove(){badges.delete(this)}})},
   window:{addEventListener(){},removeEventListener(){}},location:{pathname:'/1',search:'',hash:''},
   Image:class {},FileReader:class{readAsDataURL(){this.onload()}},
   matchMedia:()=>({matches:true}),getComputedStyle:()=>({visibility:'visible'}),
   innerWidth:600,innerHeight:800,performance,
   requestAnimationFrame:fn=>frames.push(fn),cancelAnimationFrame(){},
   setInterval:fn=>{beat=fn;return 1},clearInterval:()=>beat=null,
   MutationObserver:class{observe(){}disconnect(){}},
   IntersectionObserver:class{constructor(fn){events.intersect=fn}observe(){}unobserve(){}disconnect(){}}
 }
 vm.runInNewContext(fs.readFileSync(new URL('../extension/reader.js',import.meta.url),'utf8'),mock)
 const send=action=>{let state;events.receive({action,options:{mode:'instant'}},null,s=>state=s);return state}
 const flush=async()=>{while(frames.length)frames.shift()();await tick()}
 send('start');await flush()
 events.intersect([{target:node,isIntersecting:true}]);await flush()
 assert.equal(jobs.length,0)
 stamp=1;beat();await flush()
 assert.equal(jobs.length,1);assert.equal(badges.size,1)
 stamp=2;beat();jobs[0]({empty:true});await flush()
 assert.equal(jobs.length,2)
 jobs[1]({empty:true});await flush();beat();await flush()
 assert.equal(jobs.length,2);assert.equal(badges.size,0)
 stamp=3;beat();await flush()
 assert.equal(jobs.length,3)
 send('stop');jobs[2]({empty:true});await flush()
 assert.equal(beat,null);assert.equal(badges.size,0)
 assert.equal(send('status').enabled,false)
 send('start');await flush()
 events.intersect([{target:node,isIntersecting:true}]);await flush()
 jobs.at(-1)({grant:'https://images.example'});await tick();await flush()
 const pending=send('status')
 assert.equal(pending.grant,'https://images.example')
 assert.equal(pending.failed,0)
 assert.equal(pending.ready,0)
 assert.equal(badges.size,0)
 send('start');await flush()
 events.intersect([{target:node,isIntersecting:true}]);await flush()
 jobs.at(-1)({error:'Unreadable image'});await flush()
 assert.equal(send('status').failed,1)
 send('stop')
})

test('Instant keeps effects off even when enabled for the other profiles',()=>{
 for(const mode of ['instant','fast','quality']){
   const {settings}=options(new URLSearchParams({mode,series:'Test',effects:'on'}))
   assert.equal(settings.instant,mode==='instant')
   assert.equal(settings.autoEffects,mode!=='instant')
 }
})

test('Instant model warmup and the first page share one model load',async()=>{
 const {Translator}=await import('../lib/translator.mjs')
 const tx=new Translator('.', {instant:true})
 let loads=0
 tx.load=async()=>{loads++;await tick()}
 await Promise.all([tx.open(),tx.open()])
 assert.equal(loads,1)
 await tx.close()
 await tx.open()
 assert.equal(loads,2)
 await tx.close()
})

test('Instant repair respects adjacent masks, alpha and page edges',async()=>{
 const {diffuseInk}=await import('../lib/cleanup.mjs')
 const p=new Uint8ClampedArray(5*4*4)
 for(let i=0;i<20;i++)p.set([50,100,150,i],4*i)
 const expected=p.slice()
 const patches=[0,1,2].map(x=>({r:{x,y:0,w:1,h:3},map:[1,1,1]}))
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)p.fill(0,4*(i*5+j),4*(i*5+j)+3)
 diffuseInk(p,5,4,patches)
 assert.deepEqual(p,expected)
})

test('Instant preserves pauses before or after a glottal stop',async()=>{
 const {Translator}=await import('../lib/translator.mjs')
 const tx=new Translator('.', {instant:true,profile:'fast'})
 tx.ask=()=>assert.fail('Isolated reactions should not need a model call')
 const lines=['…っ！','ッ…！','うっ。。！'].map((jp,i)=>({jp,ocrScore:i?.91:.99}))
 await tx.translate(lines)
 assert.deepEqual(lines.map(b=>b.en),['...!','...!','...Ugh!'])
 assert.ok(lines.every(b=>b.on))
})

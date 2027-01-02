import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {png} from '../lib/png.mjs'
import {combinePatches,clean} from '../lib/cleanup.mjs'
import {applyReview,previous,memory,reading} from '../lib/review.mjs'
import {removeInk} from '../lib/ink.mjs'
import {columnSplit,joinFragments} from '../lib/regions.mjs'
test('PNG keeps decoded pixels across grayscale, colour and alpha',async()=>{
 for(const fill of ['#777','#fe7256','rgba(255,0,20,.5)']){
  const c=createCanvas(300,300),g=c.getContext('2d');g.fillStyle=fill;g.fillRect(0,0,300,300)
  const d=createCanvas(300,300).getContext('2d')
  d.drawImage(await loadImage(png(c)),0,0)
  assert.deepEqual(d.getImageData(0,0,300,300).data,g.getImageData(0,0,300,300).data)
 }
})
test('Reviewer ID and length errors never partially modify the draft',()=>{
 for(const rows of [[[1,'?','Good']],[[2,'?','OK'],[2,'?','Yes']],[[1,'?','OK'],[2,'?','日本語']]]){
  const blocks=[{en:'Before'},{en:'Before'}]
  assert.throws(()=>applyReview({lines:rows},blocks))
  assert.deepEqual(blocks.map(b=>b.en),['Before','Before'])
 }
})
test('Review matches by ID and respects corrections and required terms',()=>{
 const blocks=[{jp:'花',en:'Hana',flags:[],on:true},{jp:'私',en:'Mine',on:true,corrected:true,flags:[]},{jp:'はい',on:true,flags:[]}]
 applyReview({lines:[[3,'A','Yes.'],[1,'B','Flower'],[2,'A','My own']],cast:[['A','red hat'],['B','green hat']]},blocks,{'花':'Hana'})
 assert.deepEqual(blocks.map(b=>b.en),['Hana','Mine','Yes.'])
 assert.equal(blocks[2].speaker,'A')
})
test('Earlier events exclude future pages and keep provenance for repeated relationships',()=>{
 const pages=[1,2,3].map(id=>({id,chapter:'C',scene:{summary:'page '+id,cast:[['A','tall']],links:[['A','knows','B']]}}))
 const m=memory(previous(pages,3));assert.deepEqual(m.relationships[0].pages,[1,2])
 assert.equal(m.chapters[0].summary,'page 1 page 2')
})
test('Shouted katakana can supply a second kana reading',()=>{
 assert.equal(reading('ナニーヲシタァァァ'),'なにをしたぁ')
 assert.equal(reading('人間'),'')
})
test('Adjacent patches keep exact union and skip distant masks',()=>{
 const p=(x,y)=>({r:{x,y,w:4,h:4},map:new Uint8Array(16).fill(1)})
 const result=combinePatches([p(0,0),p(1,1),p(20,20)])
 assert.equal(result.length,2);assert.equal(result[0].map.reduce((a,b)=>a+b),23)
})
test('Remove enclosed ink without crossing a panel rule',()=>{
 const c=createCanvas(100,100),g=c.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,100,100);g.fillStyle='black';g.fillRect(50,0,2,100);g.fillRect(30,35,7,9)
 const im=g.getImageData(0,0,100,100)
 removeInk(im,{x:20,y:25,w:55,h:55})
 assert.equal(im.data[4*4050],0);assert.equal(im.data[4*4032],255)
})
test('Inactive proposals invoke no restoration, dark dialogue remains white on black',async()=>{
 const page=createCanvas(120,250),g=page.getContext('2d')
 g.fillStyle='black';g.fillRect(0,0,120,250);g.fillStyle='white';g.fillRect(49,50,5,50);g.fillRect(50,117,3,80)
 const b={x:40,y:40,w:24,h:69,on:true,flags:[]},extra={x:1,y:3,w:25,h:20,on:false,extra:true,flags:[]}
 const out=await clean(page,{blocks:[b,extra],s:1},{},{paintExtras:false})
 assert.equal(b.reverse,true);assert.equal(extra.method,'original')
 assert.equal(out.getContext('2d').getImageData(51,168,1,1).data[0],0)
})
test('Split columns only along a continuous gap',()=>{
 const seg=new Float32Array(1024**2),b={x:0,y:0,w:110,h:200}
 for(let y=0;y<200;y++)for(let x=0;x<110;x++)if(x<50||x>=60)seg[y*1024+x]=1
 const parts=columnSplit(b,{seg,s:1,ox:0,oy:0})
 assert.equal(parts.length,2);assert.ok(parts[0].x>parts[1].x)
 seg.fill(1);assert.equal(columnSplit(b,{seg,s:1,ox:0,oy:0}).length,1)
})
import {parseReview} from '../lib/review.mjs'
import {cache} from '../lib/cache.mjs'
import {importChapters} from '../lib/archive.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
test('Reviewer line protocol keeps quotes and never shifts missing IDs',()=>{
 const rows=parseReview('C|Boy|short hair\nC|Girl|a dark coat\nL2|Girl|Who said "yes"?\nL1|Boy|Yes!\nR|Boy|answers|Girl\nS|They speak.')
 const blocks=Array.from({length:2},()=>({on:true,jp:'話',flags:[]}))
 const scene=applyReview(rows,blocks)
 assert.equal(blocks[1].en,'Who said "yes"?');assert.equal(blocks[0].speaker,'Boy')
 assert.deepEqual(scene.links,[['Boy','answers','Girl']])
 assert.throws(()=>applyReview(parseReview('L1|Boy|Yes!\nL1|Boy|Oops'),blocks))
})
test('Cache separates series and prompt, and rejects damaged entries',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-cache-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const a=cache(dir,'visual',['a','prompt']);a.put({test:true})
 assert.equal(a.get().test,true)
 assert.equal(cache(dir,'visual',['a','prompt2']).get(),undefined)
 assert.equal(cache(path.join(dir,'other'),'visual',['a','prompt']).get(),undefined)
 const folder=path.join(dir,'.cache','visual')
 fs.writeFileSync(path.join(folder,fs.readdirSync(folder)[0]),'bad')
 assert.equal(a.get(),undefined)
})
test('Long series titles retain chapter numbers, including a watched archive',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-book-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 for(const ch of [11,2]){
   const file='manga'.repeat(14)+'-chapter-'+ch+'.zip',z=new AdmZip()
   z.addFile('1.jpg',Buffer.from([ch]));z.writeZip(path.join(dir,file))
   assert.equal(importChapters(dir,file),1)
 }
 assert.equal(importChapters(dir),0)
 const folders=fs.readdirSync(dir).filter(x=>!x.endsWith('.zip')).sort(new Intl.Collator('en',{numeric:true}).compare)
 assert.match(folders[0],/chapter-2-/);assert.match(folders[1],/chapter-11-/)
})
import {compareObject,groupConflict} from '../lib/review.mjs'
import {refineLayout} from '../lib/layout.mjs'
test('Repeated labels on a single page do not establish recurring identities',()=>{
 const scene={cast:[['Knight','hat'],['Knight','coat'],['Maid','bow'],['female character','hat']],links:[['Knight','knows','Maid'],['Knight','knows','Maid']],summary:''}
 const s=memory([{id:'first',scene}])
 assert.equal(s.characters.length,2)
 assert.equal(s.characters[0].pages.length,1);assert.equal(s.relationships[0].pages.length,1)
})
test('An independent reading can resolve a missing plural object without changing surrounding words',()=>{
 const b={on:true,jp:'みんな、助けに行くよ！',en:"I'll rescue him! Stay there!"}
 compareObject(b,"I’ll rescue all of you! Wait!")
 assert.equal(b.en,"I'll rescue all of you! Stay there!")
 const c={on:true,jp:'皆、彼を救え！',en:'Rescue him!'}
 assert.equal(groupConflict(c),false)
 const d={on:true,jp:'全員、ここへ！',en:'Call him!'}
 compareObject(d,'Tell everyone!');assert.equal(d.en,'Call him!')
 compareObject({...d,corrected:true},'Call everyone!')
})
test('Adjacent Japanese columns can stack for wider English lines',()=>{
 const bg=createCanvas(450,550),g=bg.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,450,550)
 const line=(x,en)=>({x,y:100,w:45,h:280,style:'dialogue',method:'white',on:true,box:{x:x+22,y:240,w:42,h:280},en})
 const blocks=[line(220,'Where have you been?'),line(175,'I thought you left this morning!')]
 refineLayout(bg,blocks)
 assert.ok(blocks[0].box.y<blocks[1].box.y)
 assert.ok(blocks[0].box.w>45)
})
test('A white gutter prevents separate dark balloons merging',()=>{
 const c=createCanvas(160,280),g=c.getContext('2d')
 g.fillStyle='black';g.fillRect(0,0,160,280);g.fillStyle='white';g.fillRect(0,61,160,15)
 const parts=()=>[15,80,145].map(y=>({extra:true,x:65,y,w:30,h:45}))
 assert.equal(joinFragments(parts(),c).length,3)
 g.fillStyle='black';g.fillRect(0,61,160,15)
 assert.equal(joinFragments(parts(),c)[0].joined,3)
})
test('Covered artwork never changes outside the requested masks on a cache hit',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-paint-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const page=createCanvas(120,160),g=page.getContext('2d');g.fillStyle='rgb(120,120,120)';g.fillRect(0,0,120,160)
 const seg=new Float32Array(1024**2)
 for(let y=60;y<70;y++)seg.fill(1,y*1024+50,y*1024+60)
 let calls=0
 const v={opts:{profile:'quality'},run:async()=>{calls++;return {output:{data:new Float32Array(3*512*512).fill(1),dispose(){}}}}}
 const run=async()=>{const c=await clean(page,{s:1,ox:0,oy:0,seg,blocks:[{on:true,x:40,y:50,w:30,h:50,flags:[]}]},v,{cacheDir:dir,id:'test',profile:'quality'});return c.getContext('2d').getImageData(0,0,120,160).data}
 const a=await run(),b=await run()
 assert.equal(calls,1);assert.deepEqual(a,b);assert.equal(a[4*(65*120+55)],255)
 for(let y=0;y<160;y++)for(let x=0;x<120;x++)if(x<48||x>61||y<58||y>71)assert.equal(a[(y*120+x)*4],120)
})
test('Repair cache replays different sized patches in the same order as inference',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-multi-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const page=createCanvas(450,300),g=page.getContext('2d');g.fillStyle='rgb(120,120,120)';g.fillRect(0,0,450,300)
 const seg=new Float32Array(1024**2).fill(1)
 let calls=0
 const v={opts:{profile:'quality'},run:async()=>({output:{data:new Float32Array(3*512*512).fill(++calls*.25),dispose(){}}})}
 const run=async()=>{const c=await clean(page,{s:1,ox:0,oy:0,seg,blocks:[{on:true,x:10,y:15,w:100,h:200,flags:[]},{on:true,x:340,y:20,w:40,h:60,flags:[]}]},v,{cacheDir:dir,id:'multi',profile:'quality'});return c.getContext('2d').getImageData(0,0,450,300).data}
 const a=await run(),b=await run()
 assert.equal(calls,2)
 assert.equal(a[4*(40*450+30)],128)
 assert.equal(b[4*(40*450+30)],128)
 assert.deepEqual(a,b)
})
import {reviewWithRetry} from '../lib/retry.mjs'
test('A timeout triggers one retry and preserves the earlier failure',()=>{
 let attempts=0
 const failed={status:'failed',error:'spawnSync ETIMEDOUT'}
 const result=reviewWithRetry(()=>++attempts===1?failed:{status:'automatic'})
 assert.equal(result.status,'automatic')
 assert.equal(result.previousFailure,failed.error)
 assert.equal(attempts,2)
 attempts=0
 assert.equal(reviewWithRetry(()=>{attempts++;return failed}).status,'failed')
 assert.equal(attempts,2)
})
import {panelRows} from '../lib/panels.mjs'
test('A sloping white channel with ink on both edges separates manga rows',()=>{
 const c=createCanvas(600,600),g=c.getContext('2d')
 g.fillStyle='black';g.fillRect(0,0,600,600)
 g.strokeStyle='white';g.lineWidth=12
 g.beginPath();g.moveTo(0,252);g.lineTo(600,198);g.stroke()
 const items=[{x:450,y:220,w:80,h:140},{x:80,y:50,w:80,h:185},{x:90,y:300,w:40,h:60}]
 assert.deepEqual(panelRows(c,items),[items[1],items[0],items[2]])
 g.fillStyle='white';g.fillRect(0,0,600,600)
 assert.deepEqual(panelRows(c,items),[])
})
import {whiteInterior} from '../lib/interior.mjs'
test('Lettering stays inside an irregular white balloon even when its bounding box includes art',()=>{
 const c=createCanvas(180,180),g=c.getContext('2d')
 g.fillStyle='black';g.fillRect(0,0,180,180)
 g.fillStyle='white'
 g.beginPath();g.arc(90,90,75,0,2*Math.PI);g.fill()
 const p=g.getImageData(0,0,180,180).data
 const box=whiteInterior(p,180,180,{x:15,y:15,w:150,h:150})
 assert.ok(box&&box.w>75&&box.h>75)
 for(let y=box.y-box.h/2;y<box.y+box.h/2;y++)for(let x=box.x-box.w/2;x<box.x+box.w/2;x++)assert.equal(p[4*(y*180+x)],255)
})
import {ReviewSession} from '../lib/session.mjs'
test('The persistent reviewer refuses a new page without confirmed context reset or image load',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-context-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const s=new ReviewSession(dir,0,1)
 s.folder=dir;s.child={}
 const sent=[]
 s.request=async cmd=>{sent.push(cmd);return 'error'}
 await assert.rejects(s.infer(Buffer.from('test'),'Prompt'),/History reset/)
 assert.deepEqual(sent,['/clear'])
 s.request=async cmd=>cmd==='/clear'?'Chat history cleared':'not loaded'
 await assert.rejects(s.infer(Buffer.from('test'),'Prompt'),/Page load/)
 s.request=async cmd=>cmd==='/clear'?'Chat history cleared':cmd.startsWith('/image')?'page.jpg image loaded':cmd
 assert.equal(await s.infer(Buffer.from('test'),'Prompt\r\n/exit'),'Prompt /exit')
 await assert.rejects(s.infer(Buffer.from('test'),'/exit'),/Invalid visual/)
})
import {checkAttribution} from '../lib/attribution.mjs'
test('A name used as an object does not become an automatic speaker or a fact',()=>{
 const scene={cast:[['Alan','coat'],['Mira','hat']],links:[['Alan','sees','Mira']],summary:'Alan casts a spell.'}
 const blocks=['I used the spell against Alan.','We should go.','Hello.'].map((en,index)=>({en,index,speaker:'Alan',flags:[]}))
 checkAttribution(blocks,scene,new Set([2]))
 assert.equal(blocks[0].speaker,undefined)
 assert.equal(blocks[1].speakerSuggestion,'Alan')
 assert.equal(blocks[2].speaker,'Alan')
 assert.deepEqual(scene.cast,[['Mira','hat']]);assert.equal(scene.links.length,0)
 assert.equal(scene.summary,'')
})
test('A shouted long vowel with a repeated initial sound can supply a kana alternative',()=>{
 assert.equal(reading('オッ:オトコオオオー'),'おとこう')
 assert.equal(reading('マッ...マホオオオー'),'まほう')
})
import {resetComplete} from '../lib/session.mjs'
test('A delayed answer or an incomplete command prompt cannot acknowledge a reset',()=>{
 const stale='C|Person|coat\r\nL1|Person|Hello.\r\n\r\n> '
 assert.equal(resetComplete(stale),false)
 assert.equal(resetComplete(stale+'Chat history cleared'),false)
 assert.ok(resetComplete(stale+'Chat history cleared\r\n\r\n\r\n> '))
 assert.ok(resetComplete('Chat history cleared\r\n\r\n\r\n> '))
})
import {completedReply} from '../lib/session.mjs'
test('Response framing waits for a complete reset even when generated dialogue contains a prompt',()=>{
 const first='L1|?|A\r\n> '
 assert.equal(completedReply(first),undefined)
 const end='L2|?|B\r\n\r\n> Chat history cleared\r\n\r\n\r\n> '
 assert.equal(completedReply(first+end),first+'L2|?|B')
})
test('A confirmed reset is reused for the next page without issuing a second clear',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-clear-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const s=new ReviewSession(dir,0,1)
 s.folder=dir;s.child={}
 const sent=[]
 s.request=async(cmd,translate)=>{sent.push(cmd);return cmd==='/clear'?'Chat history cleared':translate?'response':'page.jpg image loaded'}
 await s.infer(Buffer.from('first'),'One')
 await s.infer(Buffer.from('second'),'Two')
 assert.deepEqual(sent,['/clear','/image page.jpg','One','/image page.jpg','Two'])
})

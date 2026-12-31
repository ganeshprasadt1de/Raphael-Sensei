// Pass one or more Chromium browser executables. Install playwright-core separately for this test.
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
const {chromium}=createRequire(import.meta.url)('playwright-core')
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const {createCanvas}=createRequire(path.resolve('package.json'))('@napi-rs/canvas')
let port,fault,previews
const posts=[],id='nmkahgofdjnfpdebbegneonmjanbjfdd'
const n=14
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1:'+port),p=u.pathname
 const json=o=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(o))}
 if(p==='/api/overlay/connect')return json({key:'a'.repeat(32)})
 if(p==='/api/overlay/info')return json({api:1,version:'test',limits:{}})
 if(p==='/api/overlay'){
  if(u.searchParams.has('touch'))return json({})
  if(fault==='desktop'&&u.searchParams.get('ordinal')==='4'){fault='';req.socket.destroy();return}
  posts.push([u.searchParams.get('mode'),u.searchParams.get('ordinal')])
  const chunks=[];for await(const data of req)chunks.push(data)
  await wait(25)
  res.setHeader('content-type','image/png');return res.end(Buffer.concat(chunks))
 }
 if(p.startsWith('/image/')){
  const c=createCanvas(450,650),g=c.getContext('2d')
  g.fillStyle='white';g.fillRect(0,0,450,650);g.fillStyle='black';g.font='34px Arial';g.fillText(p,40,100)
  res.setHeader('content-type','image/png');res.end(c.toBuffer('image/png'));return
 }
 const named=p.match(/-chapter-(\d+)\.html$/)
 const k=Number(named?.[1]||p.split('/').pop())
 if(k&&req.headers['sec-fetch-dest']==='empty')previews.push(k)
 if(named&&k===2&&fault==='html'){fault='';res.writeHead(503);res.end();return}
 const next=named?'/books/another-title-chapter-'+(k+1)+'.html':'/series/book/chapter/'+(k+1)
 res.setHeader('content-type','text/html')
 if(!k)return res.end('<title>Library</title>')
 res.end('<title>My Series Chapter '+k+'</title><style>img{display:block;width:450px;height:650px}</style><main>'+Array.from({length:n},(_,i)=>'<img loading="lazy" '+(i%2?'data-src':'src')+'="/image/'+k+'/'+i+'">').join('')+'</main><a href="'+next+'">Next chapter</a><a href="/series/other/chapter/1">Other series</a>')
})
const browsers=process.argv.slice(2)
assert(browsers.length,'Pass browser paths as arguments')
server.listen(0,'127.0.0.1')
await once(server,'listening')
port=server.address().port
const scratch=fs.mkdtempSync(path.join(tmpdir(),'reader-chapters-'))
try{for(const brand of browsers){
 posts.length=0
 previews=[]
 execFileSync(process.execPath,['extension/build.mjs',scratch])
 const dir=path.join(scratch,'chrome')
 fs.writeFileSync(dir+'/background.js',fs.readFileSync(dir+'/background.js','utf8').replaceAll(':47836',':'+port))
 const ctx=await chromium.launchPersistentContext('',{executablePath:brand,headless:true,args:['--disable-extensions-except='+dir,'--load-extension='+dir],viewport:{width:840,height:800}})
 try{
 const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:12000})
 const popup=await ctx.newPage(), tab=await ctx.newPage(),base='http://127.0.0.1:'+port+'/series/book/chapter/'
 const state=()=>popup.evaluate(async()=>chrome.tabs.sendMessage((await chrome.tabs.query({currentWindow:true,active:true}))[0].id,{action:'status'})).catch(()=>null)
 const until=async fn=>{for(let i=0;i<100;i++){if(await fn(await state()))return;await wait(100)}throw Error(JSON.stringify([await state(),posts.length]))}
 const keys=()=>sw.evaluate(async()=>await result((await store()).getAllKeys()))
 await tab.goto(base+1)
 await popup.goto('chrome-extension://'+id+'/popup.html')
 await popup.waitForFunction(()=>document.querySelector('#series').value)
 await popup.check('#local')
 await popup.waitForFunction(()=>document.querySelector('#badge').textContent==='Local')
 await popup.click('#start')
 await until(s=>s?.ready===n)
 assert.equal(posts.length,n)
 await popup.click('#settings');await popup.check('#ahead')
 await until(s=>s?.progressAhead?.startsWith('2 chapters'))
 assert.equal(posts.length,n*3)
 assert.equal((await keys()).length,n*3)
 assert.equal(await tab.evaluate(()=>scrollY),0)
 console.log(brand,'before refresh',posts.length)
 await tab.reload()
 await until(s=>s?.progressAhead?.startsWith('2 chapters'))
 console.log('after refresh',posts.length)
 assert.equal(posts.length,n*3)
 await tab.goto(base+2)
 await until(s=>s?.progressAhead?.startsWith('2 chapters'))
 assert.equal(posts.length,n*4)
 assert.deepEqual(previews,[2,3,4])
 assert.equal((await keys()).length,n*3)
 assert.equal(await tab.locator('[data-raphael-overlay]').count(),n)
 await popup.uncheck('#ahead')
 await until(async s=>s?.ready===n&&(await keys()).length===n)
 await popup.click('#reader')
 for(const mode of ['fast','quality','instant']){
   await popup.locator('label').filter({has:popup.locator('input[value='+mode+']')}).click()
   await until(s=>s?.options?.mode===mode&&s.ready===n)
 }
 assert.equal(posts.length,n*6)
 await tab.evaluate(()=>{history.pushState(null,'','/series/book/chapter/3');for(const image of document.images){image.src=image.src.replace('/image/2/','/image/3/')}})
 await until(async s=>s?.ready===n&&posts.length===n*7&&(await keys()).length===n)
 await popup.click('#start')
 await until(s=>!s?.enabled)
 await tab.reload()
 await wait(400)
 assert(!(await state())?.enabled)
 await tab.goto('http://127.0.0.1:'+port+'/library')
 await until(async()=>!(await keys()).length)
 console.log(brand,'passed',posts.length)
 // A background chapter request can fail even while all visible pages are cached.
 const html=base.replace('/series/book/chapter/','/books/another-title-chapter-')
 const go=k=>tab.goto(html+k+'.html')
 posts.length=0
 await go(1)
 await popup.reload()
 await popup.waitForFunction(()=>document.querySelector('#series').value)
 await popup.click('#start')
 await until(s=>s?.ready===n)
 assert(posts.every(([,ordinal])=>ordinal==='1'))
 await popup.click('#settings')
 fault='html'
 await popup.check('#ahead')
 await until(s=>s?.progressAhead?.startsWith('2 chapters'))
 assert.equal(fault,'')
 assert.deepEqual(posts.map(p=>p[1]),['1','2','3'].flatMap(x=>Array(n).fill(x)))
 fault='desktop'
 await go(2)
 await until(s=>s?.progressAhead?.startsWith('2 chapters'))
 assert.equal(fault,'')
 assert.equal(posts.length,n*4)
 await go(3)
 await until(s=>s?.ready===n&&s.progressAhead?.startsWith('Chapter +2'))
 await go(4)
 await until(s=>s?.ready===n&&s.progressAhead?.startsWith('2 chapters'))
 assert.equal(posts.filter(p=>p[1]==='4').length,n)
 assert.equal((await keys()).length,3*n)
 await go(3)
 await until(s=>s?.ready===n&&s.progressAhead?.startsWith('2 chapters'))
 assert.equal(posts.filter(p=>p[1]==='4').length,n)
 assert.equal(posts.filter(p=>p[1]==='5').length,n)
 assert.equal((await keys()).length,3*n)
 console.log(brand,'interruption and chapter switches passed')
 }finally{await ctx.close()}
}}finally{server.close();fs.rmSync(scratch,{recursive:true,force:true,maxRetries:4})}

import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import fs from 'node:fs'
import vm from 'node:vm'

test('phone verifies a restarted laptop without sending the saved link',async()=>{
 const secret=randomBytes(16).toString('hex')
 const origin='http://192.168.1.20:47837'
 const link=origin+'/pair#'+secret
 const popup={url:'moz-extension://test/popup.html'}
 const local={},session={}
 const area=data=>({get:async()=>({...data}),set:async values=>Object.assign(data,values),remove:async k=>delete data[k]})
 const browser={storage:{local:area(local),session:area(session)},runtime:{getURL:()=>popup.url,onMessage:{addListener(){}}},tabs:{onRemoved:{addListener(){}}}}
 let base,stop,proof,stale=false
 async function start(){
   const setup=`import {Server} from 'node:http'
    const listen=Server.prototype.listen
    Server.prototype.listen=function(port,host,...args){
     if(port!==47837||host!=='127.0.0.1')throw Error('wrong listener')
     this.once('listening',()=>process.send(this.address().port))
     return listen.call(this,0,host,...args)
    }`
   const child=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(setup),'lib/phone.mjs','127.0.0.1'],
     {windowsHide:true,env:{...process.env,RAPHAEL_PHONE_PAIR:secret},stdio:['pipe','pipe','inherit','ipc']})
   const done=once(child,'exit')
   const [port]=await Promise.race([once(child,'message'),done.then(()=>{throw Error('startup failed')})])
   child.disconnect()
   base='http://127.0.0.1:'+port
   stop=async()=>{child.stdin.end();assert.deepEqual(await done,[0,null])}
 }
 const env=vm.createContext({browser,crypto,URL,AbortSignal,TextEncoder,TextDecoder,Blob,Response,indexedDB:{open:()=>({})},fetch:async(url,init)=>{
   assert.equal(new URL(url).origin,origin)
   assert.ok(!JSON.stringify([url,init]).includes(secret))
   assert.equal(init.redirect,'error')
   if(stale)return Response.json(proof)
   const res=await fetch(url.replace(origin,base),init)
   if(url.includes('/pair?'))proof=await res.clone().json()
   return res
 }})
 vm.runInContext(fs.readFileSync('extension/background.js','utf8'),env)
 await start()
 try{
   await assert.rejects(env.handle({kind:'connect',link},{url:'https://example.org'}))
   await env.handle({kind:'connect',link},popup)
   const previous=session.config.link
   assert.ok(local.pairedPhone===link)
   const headers={Authorization:'Bearer '+new URL(previous).hash.slice(1)}
   assert.equal((await fetch(base+'/api/library',{headers})).status,403)
   await stop()
   await start()
   delete session.config
   assert.equal((await fetch(base+'/api/overlay/info',{headers})).status,401)
   stale=true
   await assert.rejects(env.handle({kind:'restorePhone'},popup),/pairing changed/)
   assert.equal(session.config,undefined)
   stale=false
   await env.handle({kind:'restorePhone'},popup)
   assert.ok(session.config.phone&&session.config.link!==previous)
   await env.handle({kind:'forgetPhone'},popup)
   assert.equal(local.pairedPhone,undefined)
   assert.equal(session.config,undefined)
   assert.equal((await env.handle({kind:'restorePhone'},popup)).info,null)
 }finally{await stop()}
})

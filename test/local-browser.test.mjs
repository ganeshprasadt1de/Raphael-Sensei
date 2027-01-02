import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

test('desktop browser service accepts only the packaged reader and isolates the library',async()=>{
 const source=readFileSync('extension/build.mjs','utf8')
 const publicKey=Buffer.from(source.match(/key:'([^']+)'/)[1],'base64')
 const id=createHash('sha256').update(publicKey).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
 const origin='chrome-extension://'+id
 // Let Windows reserve a private port for this child. Never pair with a
 // desktop service that happened to be running before the test.
 const bootstrap=`
   import {Server} from 'node:http'
   const listen=Server.prototype.listen
   Server.prototype.listen=function(port,host,...rest){
     if(port!==47836||host!=='127.0.0.1')throw Error('Unexpected browser listener')
     this.once('listening',()=>process.send(this.address().port))
     return listen.call(this,0,host,...rest)
   }
 `
 const child=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(bootstrap),'lib/phone.mjs','--browser'],
   {windowsHide:true,stdio:['pipe','pipe','pipe','ipc']})
 const exit=once(child,'exit')
 const port=await Promise.race([once(child,'message').then(([port])=>port),exit.then(()=>{throw Error('Reader stopped before listening')})])
 child.disconnect()
 const base='http://127.0.0.1:'+port
 const headers={origin,'X-Raphael-Reader':'1'}
 const connect=hdr=>fetch(base+'/api/overlay/connect',{method:'POST',headers:hdr})
 try{
   const res=await connect(headers)
   assert.equal(res.status,200)
   const {key}=await res.json()
   assert.match(key,/^[\w-]{32}$/)
   for(const h of [{origin},{...headers,origin:'https://example.org'},{...headers,origin:'chrome-extension://other'},{'X-Raphael-Reader':'1'}])
     assert.equal((await connect(h)).status,403)
   const info=base+'/api/overlay/info'
   assert.equal((await fetch(info,{headers})).status,401)
   headers.authorization='Bearer '+key
   assert.equal((await fetch(info,{headers})).status,200)
   for(const p of ['/','/api/library','/api/info','/api/jobs'])
     assert.equal((await fetch(base+p,{headers})).status,403)
 }finally{child.stdin.end();assert.deepEqual(await exit,[0,null])}
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

test('desktop browser service accepts only the packaged reader and isolates the library',async()=>{
 const source=readFileSync('extension/build.mjs','utf8')
 const publicKey=Buffer.from(source.match(/key:'([^']+)'/)[1],'base64')
 const id=createHash('sha256').update(publicKey).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
 const origin='chrome-extension://'+id
 const child=spawn(process.execPath,['lib/phone.mjs','--browser'],{windowsHide:true})
 const exit=once(child,'exit')
 const base='http://127.0.0.1:47836'
 const headers={origin,'X-Raphael-Reader':'1'}
 const connect=hdr=>fetch(base+'/api/overlay/connect',{method:'POST',headers:hdr})
 try{
   let res
   for(let i=0;i<60&&!res;i++){
     if(child.exitCode!==null)throw Error('Close the running desktop service before this test')
     try{res=await connect(headers)}catch{await delay(50)}
   }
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

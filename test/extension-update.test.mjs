import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {syncExtensions} from '../lib/extension-update.mjs'

test('desktop sync updates only matching unpacked readers and retains linked folders',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'reader-sync-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const root=path.join(base,'app'),local=path.join(base,'profiles')
 for(const d of ['runtime','lib'])fs.mkdirSync(path.join(root,d),{recursive:true})
 fs.copyFileSync('package.json',path.join(root,'package.json'))
 execFileSync(process.execPath,['extension/build.mjs',base])
 fs.copyFileSync(path.join(base,'chrome.zip'),path.join(root,'lib/chromium.zip'))
 const manifest=JSON.parse(fs.readFileSync(path.join(base,'chrome','manifest.json')))
 const setup=(dir,extra={})=>{
   fs.mkdirSync(dir,{recursive:true})
   fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({...manifest,version:'1.0.1',...extra}))
   fs.writeFileSync(path.join(dir,'user.txt'),'retain')
   return dir
 }
 const brave=setup(path.join(local,'BraveSoftware/Brave-Browser/User Data/Default/UnpackedExtensions/Raphael-Sensei-001'))
 const chrome=setup(path.join(local,'Google/Chrome/User Data/Profile 2/UnpackedExtensions/Raphael Sensei'))
 const custom=setup(path.join(base,'manual'))
 const newer=setup(path.join(base,'Raphael Sensei Extensions/chrome'),{version:'99.0.0'})
 const other=setup(path.join(base,'unrelated'),{key:'invalid'})
 await assert.rejects(syncExtensions(root,local,other),/unpacked/)
 assert.deepEqual(await syncExtensions(root,local,custom),[custom])
 setup(custom)
 assert.deepEqual(new Set(await syncExtensions(root,local)),new Set([chrome,brave,custom]))
 assert.deepEqual(await syncExtensions(root,local),[])
 for(const dir of [chrome,brave,custom]){
   assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'))),manifest)
   assert.equal(fs.readFileSync(path.join(dir,'user.txt'),'utf8'),'retain')
 }
 for(const dir of [other,newer])assert(!fs.existsSync(path.join(dir,'popup.js')))
 setup(custom)
 fs.unlinkSync(path.join(custom,'reader.js'))
 fs.mkdirSync(path.join(custom,'reader.js'))
 await assert.rejects(syncExtensions(root,local,custom),/Cannot replace/)
 assert.equal(JSON.parse(fs.readFileSync(path.join(custom,'manifest.json'))).version,'1.0.1')
})
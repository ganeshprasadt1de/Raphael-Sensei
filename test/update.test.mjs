import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import Zip from 'adm-zip'
import {choose,compare,install,unpack} from '../lib/update.mjs'

const release=v=>({tag_name:'v'+v,assets:[{name:'Raphael-Sensei-v'+v+'-win-x64.zip',state:'uploaded',size:128,digest:'sha256:'+'1'.repeat(64)}]})
test('numeric beta ordering, stable releases and drafts',()=>{
  const versions=['0.1.0-beta.9','0.1.0-beta.10','0.1.0-beta.1'].map(release)
  assert.equal(choose([...versions,{...release('1.0.0'),draft:true}],'0.1.0-beta.8').version,'0.1.0-beta.10')
  assert.equal(choose(versions,'0.1.0-beta.10'),null)
  assert(compare('0.1.0','0.1.0-rc.2')>0)
  const bad=release('1.0.0');bad.assets[0].digest=null
  assert.throws(()=>choose([bad],'0.1.0'),/checksum/)
})
function fixture(extra){
 const zip=new Zip()
 const data={'Raphael-Sensei.exe':'MZfile','package.json':'{"name":"raphael-sensei","version":"1.0.0"}','main.mjs':'new','desktop.mjs':'v2','settings.default.json':'{}','01_Setup.cmd':'setup','lib/update.mjs':'update'}
 for(const [name,value] of Object.entries({...data,...extra}))zip.addFile(name,Buffer.from(value))
 const bytes=zip.toBuffer()
 return [bytes,{version:'1.0.0',size:bytes.length,digest:'sha256:'+createHash('sha256').update(bytes).digest('hex')}]
}
test('reject modified downloads and protected paths before writing',()=>{
 const [buf,meta]=fixture()
 buf[0]^=1
 assert.throws(()=>unpack(buf,meta),/verification/)
 for(const name of ['settings.json','books/title.json','Manga/page.png','models/file.gguf','runtime/node.exe','node_modules/dep','lib/CON.txt','lib/nested/file']){
   assert.throws(()=>unpack(...fixture({[name]:'oops'})),/Unexpected/)
 }
 assert.throws(()=>unpack(...fixture({'package.json':'{}'})),/match/)
})
test('rollback on restart failure and preserve both launchers and user data',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'update-check-')),root=path.join(home,'Raphael-Sensei')
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const originals=['settings.json','main.mjs','Raphael-Sensei.exe','../Raphael-Sensei.exe','books/x/reading.txt','Manga/x/Output/1.png','models/tx.gguf','runtime/appearance.txt']
 for(const name of originals){
   const f=path.join(root,name)
   fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'old')
 }
 const files=unpack(...fixture())
 await assert.rejects(install(root,files,true,()=>{throw Error('restart failed')}),/restart failed/)
 for(const name of originals)assert.equal(fs.readFileSync(path.join(root,name),'utf8'),'old')
 assert(!fs.existsSync(path.join(root,'desktop.mjs')))
 await install(root,files,true,file=>assert.equal(file,path.join(home,'Raphael-Sensei.exe')))
 for(const name of originals)assert.equal(fs.readFileSync(path.join(root,name),'utf8'),name.endsWith('.exe')?'MZfile':name==='main.mjs'?'new':'old')
 assert(!fs.readdirSync(root).some(n=>n.startsWith('.update-')))
})

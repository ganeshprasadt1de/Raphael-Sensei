import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import Zip from 'adm-zip'
import {extractRuntime} from '../lib/installation.mjs'
import {importChapters} from '../lib/archive.mjs'

function fixture(t,entries){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'reader-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const file=path.join(root,'chapter.cbz'),dir=path.join(root,'bin')
 const z=new Zip()
 for(const [name,value] of entries)z.addFile(name,Buffer.from(value))
 z.writeZip(file)
 return {file,dir,root}
}
test('repair an installed file with the right length but wrong bytes',async t=>{
 const {file,dir}=fixture(t,[['library.dll','correct']])
 fs.mkdirSync(dir)
 fs.writeFileSync(path.join(dir,'library.dll'),'damaged')
 await extractRuntime([file],dir)
 assert.equal(fs.readFileSync(path.join(dir,'library.dll'),'utf8'),'correct')
})
for(const entries of [[],[['nested/library.dll','data']],[['a.dll','a'],['A.dll','b']]]){
 test('reject invalid runtime layout before writing '+entries.length,async t=>{
  const {file,dir}=fixture(t,entries)
  await assert.rejects(extractRuntime([file],dir))
  assert(!fs.existsSync(dir))
 })
}
test('nested manga pages use natural order and stable import identity',t=>{
 const {root}=fixture(t,[['vol/10.jpg','b'],['vol/2.jpg','a']])
 assert.equal(importChapters(root),2)
 const pages=fs.readdirSync(root,{recursive:true}).filter(p=>p.endsWith('.jpg')).sort()
 assert.deepEqual(pages.map(p=>fs.readFileSync(path.join(root,p),'utf8')),['a','b'])
 assert.equal(importChapters(root),0)
})

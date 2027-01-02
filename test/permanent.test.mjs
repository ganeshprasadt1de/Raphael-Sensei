import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {startSearch} from '../lib/catalog.mjs'
import {refreshContext,coverName,fetchCover} from '../lib/covers.mjs'
test('completed searches survive age and disabled sources stay untouched',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'context-'))
 t.after(()=>fs.rmSync(root,{recursive:true}))
 const title='Northern Crossing',dir=path.join(root,'example'),cache=path.join(dir,'.cache')
 fs.mkdirSync(cache,{recursive:true})
 fs.writeFileSync(path.join(dir,'series.json'),JSON.stringify({title}))
 {
   const file=path.join(cache,'series-search.json')
   for(const match of [null,{id:5}]){
     const data=JSON.stringify({version:5,title,time:1,match})
     fs.writeFileSync(file,data)
     const result=startSearch(dir,title,true)
     assert.equal(result.status,match?'cached':'unmatched')
     assert.deepEqual(result.match,match)
     assert.equal(fs.readFileSync(file,'utf8'),data)
   }
 }
 const cover=path.join(cache,coverName(title))
 fs.writeFileSync(cover,'old')
 fs.utimesSync(cover,1,1)
 await fetchCover(dir,title,()=>true)
 assert.equal(fs.statSync(cover).mtimeMs,1000)
 assert.match(await refreshContext(root,'example',()=>({})),/Settings/)
 await assert.rejects(refreshContext(root,'../bad',()=>({})))
})
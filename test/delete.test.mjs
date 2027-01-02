import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {deletion} from '../lib/delete.mjs'
import {shelf} from '../lib/shelf.mjs'

const join=path.join,put=fs.writeFileSync,exists=fs.existsSync
function fixture(t){
 const root=fs.mkdtempSync(join(import.meta.dirname,'deletion-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const books=join(root,'books'),base=join(books,'a'),out=join(base,'output')
 fs.mkdirSync(out,{recursive:true})
 put(join(base,'series.json'),'{"title":"Test"}')
 const {input,output,cache}=shelf(base)
 const file=join(input,'renamed.cbz')
 put(file,'sample')
 const hash=createHash('sha256').update('sample').digest('hex').slice(0,12)
 const folder='chapter-1.1-'+hash
 fs.mkdirSync(join(cache,folder))
 put(join(cache,folder,'.complete'),hash)
 const page=folder+'-0001-1234567-quality.png'
 put(join(out,page),'page')
 const strip=join(output,'Chapter 1.1 (Quality).png')
 put(strip,'strip')
 const s=fs.statSync(strip)
 put(join(base,'strips.json'),JSON.stringify({[JSON.stringify([folder,null,'quality'])]:{name:path.basename(strip),stamp:[s.size,s.mtimeMs]}}))
 const run=(confirm,action='deleteChapter',p=page)=>deletion(books,{id:'a',page:p,action,confirm})
 return {run,base,file,strip,folder,page,cache,out,input,root,books}
}
test('cancel leaves files intact and confirmation removes only the chosen archive',async t=>{
 const {run,page,out,file,strip,folder,cache}=fixture(t)
 const other=join(out,page.replace(folder,'chapter-1.1-abcdef123456'))
 put(other,'other')
 const {token}=await run()
 assert.ok(exists(file)&&exists(strip))
 await run(token)
 assert.ok(exists(other))
 for(const f of [file,strip,join(cache,folder),join(out,page)])assert.ok(!exists(f))
})
test('keep the other mode and its source',async t=>{
 const {run,page,out,file,strip}=fixture(t)
 const fast=join(out,page.replace('quality','fast'))
 put(fast,'fast')
 await run((await run()).token)
 assert.ok(exists(fast)&&exists(file)&&!exists(strip))
})
test('reject stale confirmations and changed strips',async t=>{
 const {run,out,page,file,strip}=fixture(t)
 const {token}=await run()
 put(join(out,page),'different')
 await assert.rejects(run(token),/changed/)
 put(strip,'replace')
 await assert.rejects(run(),/changed/)
 assert.ok(exists(file))
})
test('series removal preserves other series and outside files',async t=>{
 const {run,books,file,base,strip,root}=fixture(t)
 const other=join(books,'second')
 fs.mkdirSync(other)
 const external=join(root,'original.zip')
 put(external,'sample')
 await run((await run(null,'deleteSeries')).token,'deleteSeries')
 assert.ok(!exists(base)&&!exists(file)&&!exists(strip)&&exists(external)&&exists(other))
})
test('reject invalid markers and shared folders',async t=>{
 const {run,base,books}=fixture(t)
 const other=join(books,'b')
 fs.mkdirSync(other)
 put(join(other,'shelf.txt'),'Test')
 await assert.rejects(run(null,'deleteSeries'),/share/)
 put(join(base,'shelf.txt'),'..')
 await assert.rejects(run(null,'deleteSeries'),/Invalid/)
})
test('clean up loose sources by page hash and rebuild remaining history',async t=>{
 const {run,base,input,out}=fixture(t)
 const id=createHash('sha256').update('3:abc').digest('hex')
 const p='p-'+id.slice(0,7)+'-fast.png'
 put(join(input,'p.jpg'),'abc')
 put(join(input,'q.jpg'),'abc')
 put(join(out,p),'p')
 put(join(out,p.replace('.png','.json')),JSON.stringify({id}))
 const h=join(base,'history.json')
 put(h,JSON.stringify({pages:[{id,lines:[]},{id:'keep',lines:[]}]}))
 await run((await run(null,'deleteChapter',p)).token,'deleteChapter',p)
 assert.ok(!exists(join(input,'p.jpg'))&&exists(join(input,'q.jpg')))
 assert.deepEqual(JSON.parse(fs.readFileSync(h)).pages,[{id:'keep',lines:[]}])
})

test('last chapter keeps series context and removes disposable data',async t=>{
 const {base,run}=fixture(t)
 const dir=join(base,'.cache')
 fs.mkdirSync(dir,{recursive:true})
 const keep=['series-search.json','universe-search.json','cover-'+'a'.repeat(32)+'.jpg']
 for(const name of [...keep,'temporary'])put(join(dir,name),'data')
 await run((await run()).token)
 assert.deepEqual(fs.readdirSync(dir).sort(),keep.sort())
})

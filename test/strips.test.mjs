import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {shelf} from '../lib/shelf.mjs'
import {exportChapters} from '../lib/strips.mjs'
import {png} from '../lib/png.mjs'

test('series migration and complete ordered exports with mixed widths and edits',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'shelf-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  function series(id){
    const base=path.join(root,'books',id)
    fs.mkdirSync(path.join(base,'input'),{recursive:true})
    fs.writeFileSync(path.join(base,'series.json'),JSON.stringify({title:'星: A/B'}))
    return base
  }
  const base=series('book'),folder='Book Chapter 5-123456789abc'
  fs.writeFileSync(path.join(base,'input','book.zip'),'original')
  const s=shelf(base)
  assert.deepEqual(s,shelf(base))
  assert.notEqual(shelf(series('another')).input,s.input)
  assert.equal(fs.readFileSync(path.join(s.input,'book.zip'),'utf8'),'original')
  const dir=path.join(base,'output'),src=path.join(s.cache,folder)
  fs.mkdirSync(path.join(dir,'edited'),{recursive:true})
  fs.mkdirSync(src);fs.writeFileSync(path.join(src,'.complete'),'x')
  function page(i,w,color,edit=false){
    const canvas=createCanvas(w,5),ctx=canvas.getContext('2d')
    ctx.fillStyle=color;ctx.fillRect(0,0,w,5)
    fs.writeFileSync(path.join(dir,edit?'edited':'',folder+'-'+i+'-abcdef1-fast.png'),png(canvas))
  }
  for(const i of ['0001','0002'])fs.writeFileSync(path.join(src,folder+'-'+i+'.jpg'),'x')
  page('0002',2,'black')
  await exportChapters(s)
  assert.equal(fs.readdirSync(s.output).length,0)
  page('0001',4,'red')
  await exportChapters(s)
  const dest=path.join(s.output,'Chapter 5 (Fast).png')
  const image=await loadImage(dest)
  assert.equal(image.width,4);assert.equal(image.height,10)
  const ctx=createCanvas(4,10).getContext('2d')
  ctx.drawImage(image,0,0)
  const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data]
  assert.deepEqual(pixel(1,4),[255,0,0,255])
  assert.deepEqual(pixel(1,5),[0,0,0,255])
  assert.deepEqual(pixel(0,5),[255,255,255,255])
  page('0002',2,'blue',true)
  await exportChapters(s)
  ctx.drawImage(await loadImage(dest),0,0)
  assert.deepEqual(pixel(1,5),[0,0,255,255])
  fs.writeFileSync(dest,'mine')
  await exportChapters(s)
  assert.equal(fs.readFileSync(dest,'utf8'),'mine')
  assert.equal(fs.readdirSync(s.output).length,2)
})

import {archiveOut} from '../lib/archive.mjs'
test('identical CBZ exports reuse the existing archive and changes preserve prior editions',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cbz-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const page=path.join(dir,'01-fast.png')
  fs.writeFileSync(page,'first')
  const first=archiveOut(dir,'series','fast')
  assert.equal(archiveOut(dir,'series','fast'),first)
  fs.writeFileSync(page,'other')
  assert.notEqual(archiveOut(dir,'series','fast'),first)
  assert.ok(fs.existsSync(first))
})

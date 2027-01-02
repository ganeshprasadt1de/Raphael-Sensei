import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import Zip from 'adm-zip'
import {parseName,archiveStem} from '../lib/names.mjs'
import {suggest} from '../lib/series.mjs'
import {importChapters} from '../lib/archive.mjs'
import {exportChapters} from '../lib/strips.mjs'
import {createCanvas} from '@napi-rs/canvas'
test('decimal chapters stay distinct from whole numbers',()=>{
  for(const [file,number] of [['City Ch. 1.1.cbz','1.1'],['City Chapter 11.zip','11'],['町 第４２．３話.zip','42.3'],['Town-423.cbz','423'],['42.3.zip','42.3'],['Town ch 1_1.zip','1.1']]){
    assert.equal(parseName(file).number,number)
    assert.equal(parseName(archiveStem(file,{})).number,number)
  }
  assert.equal(parseName('red-sky-chapter-42.3.zip').title,'Red Sky')
  assert.equal(parseName('001.png').title,'')
})
test('metadata, renamed archives, repacked images, and correction in place',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'names-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const [input,cache,work,output]=['Input','cache','output-work','OutputFiles'].map(s=>path.join(base,s))
  for(const dir of [input,cache,work,output,path.join(base,'output')])fs.mkdirSync(dir)
  const archive=path.join(input,'manga-chapter-423.zip')
  const z=new Zip(),png=createCanvas(8,8).toBuffer('image/png')
  z.addFile('1.png',png)
  z.addFile('ComicInfo.xml',Buffer.from('<ComicInfo><Series>Blue &amp; Gold</Series><Number>42.3</Number></ComicInfo>'))
  z.writeZip(archive)
  assert.equal((await suggest(archive,false)).title,'Blue & Gold')
  assert.equal(importChapters(input,undefined,undefined,cache),1)
  fs.copyFileSync(archive,path.join(input,'Different.zip'))
  z.addFile('notes.txt',Buffer.from('different archive'))
  z.writeZip(path.join(input,'Blue Chapter 42.3.cbz'))
  assert.equal(importChapters(input,undefined,undefined,cache),0)
  const [folder]=fs.readdirSync(cache)
  assert.match(folder,/chapter-42\.3-/)
  const conf=path.join(base,'series.json')
  fs.writeFileSync(conf,'{}')
  fs.writeFileSync(path.join(base,'output',folder+'-0001-1234567-fast.png'),png)
  await exportChapters({base,output,cache})
  const original=fs.statSync(path.join(output,'Chapter 42.3 (Fast).png'))
  fs.writeFileSync(conf,JSON.stringify({chapterNumbers:{[folder.slice(0,-13)]:'1.1'}}))
  await exportChapters({base,output,cache})
  await exportChapters({base,output,cache})
  assert.deepEqual(fs.readdirSync(output),['Chapter 1.1 (Fast).png'])
  assert.equal(fs.statSync(path.join(output,'Chapter 1.1 (Fast).png')).ino,original.ino)
})

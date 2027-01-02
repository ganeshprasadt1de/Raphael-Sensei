import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {ReviewSession} from '../lib/session.mjs'
import {editPage} from '../lib/editorial.mjs'
import {reading} from '../lib/review.mjs'
import {identifyEffect} from '../lib/captions.mjs'
test('discard unexpected image replies and require a fresh image confirmation',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manga-recovery-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const s=new ReviewSession(dir,0,1)
 s.folder=dir;s.child={};s.cleared=true
 const sent=[],answers=['I cannot view page.jpg','Chat history cleared','page.jpg image loaded','ok']
 s.request=async cmd=>{sent.push(cmd);return answers.shift()}
 assert.equal(await s.infer(Buffer.from('test'),'translate'),'ok')
 assert.deepEqual(sent,['/image page.jpg','/clear','/image page.jpg','translate'])
 s.request=async cmd=>cmd==='/clear'?'Chat history cleared':'wrong'
 await assert.rejects(s.infer(Buffer.from('test'),'never'),/Page load failed/)
})
test('bracketed item titles keep a word boundary',()=>{
 const b={on:true,en:'Magic Sword【Durandal】',jp:'魔剣【デュランダル】'}
 editPage([b],[],{},reading)
 assert.equal(b.en,'Magic Sword: Durandal')
})
test('a visual caption needs corroborating Japanese and English',()=>{
 assert.equal(identifyEffect('ギュッ|squeeze'),'SQUEEZE')
 assert.equal(identifyEffect('むにっ|Squish'),'SQUISH')
 for(const wrong of ['が|Gah','ガガガ|Gaga','むにっ|Pop','なし|NONE','きゅっ|squeeze\nMore'])assert.equal(identifyEffect(wrong),undefined)
})

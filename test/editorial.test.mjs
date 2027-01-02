import test from 'node:test'
import assert from 'node:assert/strict'
import {cpuBudget} from '../lib/vision.mjs'
import {editPage} from '../lib/editorial.mjs'
import {reading,compareObject} from '../lib/review.mjs'
import {stitch} from '../lib/margins.mjs'
test('thread limits respect core count and system pressure',()=>{
 const opts={threads:4,ocrThreads:12,repairThreads:8}
 const count=(k,c=24,f=8,l=.1)=>cpuBudget(k,opts,c,f*1024**3,l)
 assert.equal(count('encoder_model'),12)
 assert.equal(count('decoder_model',16),8)
 assert.equal(count('lama-manga'),8)
 assert.equal(count('encoder_model',24,3),4)
 assert.equal(count('decoder_model',24,8,.6),4)
 assert.equal(count('comic-text-detector'),4)
})
test('overlapping vertical tiles keep punctuation and unmatched parts',()=>{
 assert.equal(stitch(['本日は晴','晴天です。','です。明日','も晴れ']),'本日は晴天です。明日も晴れ')
})
const line=(jp,en)=>({jp,en,on:true,flags:[]})
test('stretched calls need evidence and never replace approved terms',()=>{
 const shout=line('コッ:コゾオオオオー','Cough')
 const others=[{...shout,corrected:true},line('コゾウ','Young monk'),line('ゾッ:ゾゾオオオオー','Zzz')]
 editPage([shout,...others],[],{},reading)
 assert.equal(shout.en,'You... you brat!')
 assert.deepEqual(others.map(b=>b.en),['Cough','Young monk','Zzz'])
 const term=line(shout.jp,'Approved')
 editPage([term],[],{'コゾ':'Approved'},reading)
 assert.equal(term.en,'Approved')
})
test('a repeated motion needs two aligned blocks',()=>{
 const b={...line('ぷる','Puru'),x:10,y:15,w:40,h:64}
 const c={...b,y:90},d={...b,x:300}
 editPage([b,c,d],[],{},reading)
 assert.equal(b.en,'Tremble')
 assert.equal(c.en,b.en)
 assert.equal(d.en,'Puru')
})
test('a proper name needs a single consistent earlier spelling',()=>{
 const b=line('マリーナには','Marena…')
 const h=[line('あれはマリーナです','That is Marina.')]
 editPage([b],h,{},reading)
 assert.equal(b.en,'Marina…')
 const c=line('マリーナには','Marena…')
 editPage([c],[...h,line('マリーナ','Meet Mariana.')],{},reading)
 assert.equal(c.en,'Marena…')
})
test('group address must corroborate the same action',()=>{
 const b=line('みんな行くよ!',"I'll guide him! Follow me!")
 compareObject(b,"I'll guide you! Everyone, come with me!")
 assert.equal(b.en,"I'll guide you all! Follow me!")
})

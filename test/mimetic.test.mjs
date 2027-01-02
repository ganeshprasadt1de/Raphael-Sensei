import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {classifyMarks} from '../lib/reading-consensus.mjs'

test('require both a mimetic reading and shaded art before excluding uncertain lettering',()=>{
 const page=createCanvas(100,120),g=page.getContext('2d')
 const mark={x:22,y:20,w:28,h:65,jp:'ドキドキ',confidence:.55,ocrScore:.9,extra:false}
 function classify(patch={},names={},terms={}){
   const b={...mark,...patch}
   classifyMarks(page,[b],names,terms)
   return b.extra
 }
 g.fillStyle='white'
 g.fillRect(0,0,100,120)
 assert.equal(classify(),false)
 g.fillStyle='#bbb'
 g.fillRect(0,0,100,120)
 assert.equal(classify(),true)
 assert.equal(classify({jp:'アレックス'}),false)
 assert.equal(classify({confidence:.98}),false)
 assert.equal(classify({sourceEdited:true}),false)
 assert.equal(classify({},{[mark.jp]:'Name'}),false)
 assert.equal(classify({},{},{[mark.jp]:'Title'}),false)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {draftProfile,MODELS} from '../lib/translator.mjs'

test('choose the page model only for a complete installation with graphics headroom',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'draft-check-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,MODELS.quality)
  const select=(room,opts={},prefetch=true)=>draftProfile({profile:'fast',gpuLayers:'auto',...opts},
    prefetch,{freeWithinTargetMiB:room},dir,{[MODELS.quality]:{size:2}})
  assert.equal(select(8192),'fast')
  fs.writeFileSync(file,'1')
  assert.equal(select(8192),'fast')
  fs.writeFileSync(file,'12')
  for(const instant of [true,false]){
    assert.equal(select(8192,{instant}),'quality')
    assert.equal(select(8191,{instant}),'fast')
    assert.equal(select(9000,{instant,gpuLayers:4}),'fast')
    assert.equal(select(9000,{instant},false),'fast')
  }
  assert.equal(select(0,{profile:'quality'}),'quality')
})

import {objectQuestion} from '../lib/translator.mjs'
test('keep a split object and past question together without guessing who acted',()=>{
  const a={jp:'最後の扉を',x:160,y:10,h:100,w:40,ocrScore:.99}
  const b={jp:'開けた！？',x:30,y:20,h:91,w:30,ocrScore:.99}
  const join=(x,y)=>objectQuestion([x,y],[x,y])
  assert.deepEqual(join(a,b),[[0,'最後の扉が開けられた！？',true]])
  assert.deepEqual(join({...a,jp:'彼が扉を'},b),[[0,'彼が扉を開けた！？',false]])
  for(const change of [{jp:'開けた。'},{speaker:'Anna'},{y:150},{approved:'Hello'},{sourceEdited:true},{ocrScore:.5},{panel:5}])
    assert.deepEqual(join(a,{...b,...change}),[])
})

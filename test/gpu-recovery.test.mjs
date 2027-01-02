import child from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import assert from 'node:assert/strict'
import test from 'node:test'
import {probe,prepareReviewHeader,reviewLayers} from '../lib/hardware.mjs'
import fs from 'node:fs'
import path from 'node:path'

test('Quality reuses the loaded model header but recomputes memory limits',async t=>{
 const folder=path.resolve(import.meta.dirname,'../models')
 if(!['Qwen3VL-8B-Instruct-Q4_K_M.gguf','mmproj-Qwen3VL-8B-Instruct-F16.gguf'].every(f=>fs.existsSync(path.join(folder,f))))
   return t.skip('Requires local Quality models')
 const first=prepareReviewHeader(folder)
 assert.equal(prepareReviewHeader(folder),first)
 const {meta}=await first
 const opts={gpuMemoryPercent:75},device={total:16384,free:16000}
 const layers=()=>reviewLayers(device,opts,folder)
 const full=await layers()
 assert.equal(full,meta.block_count+1)
 device.free=9000
 const partial=await layers()
 assert.ok(partial>0&&partial<full)
 device.free=4096
 assert.equal(await layers(),0)
 device.free=16000
 assert.equal(await layers(),full)
 assert.equal(prepareReviewHeader(folder),first)
})

test('GPU scheduling recovers when memory used by another process becomes free',t=>{
 const original=child.execFileSync
 const opts={localCUDA:true,gpuMemoryPercent:75}
 let free=6700,cap=16000,probes=0
 child.execFileSync=(cmd,args,...extra)=>{
   if(cmd==='nvidia-smi')return 'NVIDIA Example, 16303, '+free
   if(args?.[0]==='--list-devices'){
     probes++
     return 'CUDA0: NVIDIA Example (16275 MiB, '+Math.min(cap,free)+' MiB free)'
   }
   return original(cmd,args,...extra)
 }
 syncBuiltinESMExports()
 t.after(()=>{child.execFileSync=original;syncBuiltinESMExports()})
 const before=probe(opts)
 assert.deepEqual(probe(opts),before)
 assert.equal(probes,1)
 free=14000
 const after=probe(opts),fresh=probe({...opts})
 assert.equal(before.free,6700)
 assert.equal(after.free,14000)
 assert.equal(after.free,fresh.free)
 free=5200
 assert.equal(probe(opts).free,free)
 assert.equal(probes,3)
 cap=10000;free=15000
 assert.equal(probe(opts).free,cap)
 assert.equal(probes,4)
 assert.equal(probe({gpu:'cpu'}),undefined)
})

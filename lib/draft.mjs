import {priority} from './hardware.mjs'
priority()
import './offline.mjs'
import {cache} from './cache.mjs'
import path from 'node:path'
import {Translator,MODELS} from './translator.mjs'
import {writeJSON,readJSON} from './story.mjs'
import {reading} from './review.mjs'
import {readDrafts} from './draft-stream.mjs'
const [job,mode]=process.argv.slice(2)
const {items:batch,modelDir,opts,glossary}=readJSON(job)
// The tracking split changes with free memory. Scheduling is independent
// of the prompt, glossary and model. Keep the actual limits on the worker.
const cacheOpts={...opts}
for(const k of Object.keys(cacheOpts)){
 if(/Min(RamGiB|VramMiB)$/.test(k)||['gpuName','gpuUsagePercent','gpuMemoryPercent','threadPercent','priority','overlapDraft','overlapRepair','overlapTracking'].includes(k))delete cacheOpts[k]
}
delete cacheOpts.trackingThreads
delete cacheOpts.threads
const items=[]
const tx=new Translator(modelDir,opts)
try{
 let recent=[]
 for await(const item of mode==='stream'?readDrafts(process.stdin):batch){
   // Start loading during recognition. Translation awaits this same promise.
   if(item.warm){tx.open().catch(()=>{});continue}
   const terms=item.terms||glossary
   delete item.terms
   items.push(item)
   const t=performance.now()
   const blocks=item.blocks.map(b=>{
     const kana=reading(b.jp)
     return kana&&b.h>3*b.w&&/[ァィゥェォー]{2,}|ヲ|オ{3,}/.test(b.jp)?{...b,jp:kana,original:b.jp}:b
   })
   const scene={...item.scene,history:opts.history?[...item.scene.history,...recent].slice(-12):[]}
   const store=cache(path.dirname(path.dirname(job)),'translation',[blocks,terms,cacheOpts,scene],['models/'+MODELS[opts.profile]])
   const before=store.get()
   if(before){item.blocks=before;item.cached=true}
   else await tx.translate(blocks,terms,opts.history,scene)
   for(const b of blocks)if(b.original){b.reading=b.jp;b.jp=b.original;delete b.original}
   if(!before){item.blocks=blocks;store.put(blocks)}
   recent.push(...item.blocks.filter(b=>b.on&&!b.extra).map(b=>b.jp+' → '+b.en))
   recent=recent.slice(-8)
   item.elapsed=(performance.now()-t)/1000
 }
 writeJSON(job,{items,info:tx.info})
}finally{await tx.close()}

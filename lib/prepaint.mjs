import os from 'node:os'
import {effects} from './effects.mjs'
import {clean} from './cleanup.mjs'

// A reviewer can change wording and speakers. Never share its mutable blocks
// with concurrent painting. Check the mask inputs again before accepting work.
const signature=blocks=>JSON.stringify(blocks.map(b=>[b.index,b.x,b.y,b.w,b.h,b.on,b.extra,b.margin,b.display,b.caption,b.banner,b.tail,b.inkBox,!!b.effectOCR]))
export function canOverlap(opts,freeVRAM,freeRAM=os.freemem(),cores=os.availableParallelism()){
 return opts.overlapRepair!==false&&opts.gpu!=='cpu'&&freeVRAM>=(opts.repairMinVramMiB??10500)&&freeRAM>=(opts.repairMinRamGiB??6)*1024**3&&
   (opts.threads||4)+(opts.repairThreads||opts.threads||4)<=(opts.threadBudget??Math.min(12,Math.floor(cores/2)))
}
export async function prepareRepair(current,vision,options,fx){
 const blocks=current.det.blocks.map(b=>({...b,flags:[]}))
 effects(blocks,fx,options)
 const key=signature(blocks)
 for(const b of blocks)b.flags=[]
 const canvas=await clean(current.page,{...current.det,blocks},vision,options)
 return {key,blocks,canvas}
}
export function useRepair(work,blocks){
 if(!work||work.key!==signature(blocks))return
 for(const [i,b] of blocks.entries()){
   const source=work.blocks[i]
   for(const k of ['on','style','scale','angle','fill','erase','method','reverse','paper','outline','h','box','captionCenter','repairPixels']){
     if(Object.hasOwn(source,k))b[k]=source[k]
   }
   b.flags.push(...source.flags)
 }
 return work.canvas
}

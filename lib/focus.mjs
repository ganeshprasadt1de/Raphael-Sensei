import {reviewerFile} from './accelerator.mjs'
import {cache} from './cache.mjs'
import {createCanvas} from '@napi-rs/canvas'
export async function focusRead(page,story,id,opts,prompt){
 return (await focusBatch([[page,id]],story,opts,prompt))[0]
}

// Encode independent views together. Keep the model turns separate so that
// one view cannot supply lettering or context for another vote.
export async function focusBatch(views,story,opts,prompt){
 const jobs=await Promise.all(views.map(async ([page,id])=>{
   const store=cache(story.where,'visual',[id,'focus',prompt,opts.gpu,opts.gpuLayers],['models/Qwen3VL-8B-Instruct-Q4_K_M.gguf','models/mmproj-Qwen3VL-8B-Instruct-F16.gguf',reviewerFile(opts)])
   const saved=store.get()
   if(saved)return {saved}
   const w=Math.min(page.width,1100),c=createCanvas(w,Math.round(page.height*w/page.width))
   c.getContext('2d').drawImage(page,0,0,c.width,c.height)
   return {store,image:views.length>1?await c.encode('jpeg',96):c.toBuffer('image/jpeg',96)}
 }))
 const results=[]
 for(const {store,image,saved} of jobs){
   if(saved){results.push({...saved,cached:true});continue}
   const raw=await opts.session.infer(image,prompt)
   if(!raw||raw.length>500)throw Error('Invalid visual answer length')
   store.put({raw})
   results.push({raw,cached:false})
 }
 return results
}

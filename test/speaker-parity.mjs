// Run from the app folder with the optional NPU runtime installed.
// node test/speaker-parity.mjs page1.jpg page2.jpg ...
import {Magi} from '../lib/magi.mjs'
import {trackPage} from '../lib/characters.mjs'
import {Vision,makePage,overlap} from '../lib/vision.mjs'
import {basename} from 'node:path'

// Match by region. A detector query can change without changing the person.
function pairRegions(left,right){
 const scores=[]
 for(const [i,a] of left.entries())for(const [j,b] of right.entries()){
   const area=overlap(a,b)
   const iou=area/(a.w*a.h+b.w*b.h-area)
   if(iou>.5)scores.push({iou,i,j})
 }
 const pairs=new Map(),used=new Set()
 for(const {i,j} of scores.sort((a,b)=>b.iou-a.iou)){
   if(pairs.has(i)||used.has(j))continue
   pairs.set(i,j)
   used.add(j)
 }
 return pairs
}

async function infer(model,page){
 const start=performance.now()
 const tracks=await model.detect(page)
 const {people,relation}=tracks
 const scores=await model.match(people,people,relation)
 const n=people.length
 tracks.affinity=people.map((_,i)=>people.map((_,j)=>
   +(1/(1+Math.exp(-(scores[i*n+j]+scores[j*n+i])/2))).toFixed(3)))
 return {tracks,ms:Math.round(performance.now()-start)}
}

function assign(id,source,tracks){
 const blocks=source.map((b,index)=>({...b,index,on:true}))
 for(const p of tracks.people)p.appearance=Buffer.from(p.vec.buffer,p.vec.byteOffset,p.vec.byteLength).toString('base64')
 const cast=trackPage({id,det:{blocks},tracks},{})
 return {speakers:blocks.map(b=>b.person?.index),cast}
}

async function verify(files){
 const opts={vision:'dml',gpuOCR:true,adapter:0,threads:4,ocrThreads:4,threshold:.41}
 const cpu=new Magi('models',opts),split=new Magi('models',{...opts,npuPortraits:true})
 const vision=new Vision('models',opts)
 async function read(page){
   const det=await vision.detect(page)
   await vision.ocr(page,det.blocks)
   return det.blocks
 }
 try{
   for(const [index,file] of files.entries()){
     const page=await makePage([file]),id=basename(file)
     const first=index%2?split:cpu,second=index%2?cpu:split
     const [a,source]=await Promise.all([infer(first,page),read(page)])
     const [b,repeat]=await Promise.all([infer(second,page),read(page)])
     const [base,candidate]=first===cpu?[a,b]:[b,a]
     const l=assign(id,source,base.tracks),r=assign(id,source,candidate.tracks)
     const pairs=pairRegions(base.tracks.people,candidate.tracks.people)
     const changes=[]
     for(const [i,v] of l.speakers.entries()){
       if(v===undefined?r.speakers[i]!==undefined:!pairs.has(v)||pairs.get(v)!==r.speakers[i])changes.push(i)
     }
     let groups=0
     for(const [i,j] of pairs)for(const [k,t] of pairs){
       if(i<k&&(l.cast[i].key===l.cast[k].key)!==(r.cast[j].key===r.cast[t].key))groups++
     }
     const ocr=source.length!==repeat.length||source.some((v,i)=>v.jp!==repeat[i].jp)
     const regions={}
     let maxShift=0
     for(const key of ['people','texts','panels']){
       const x=base.tracks[key],y=candidate.tracks[key]
       const matches=pairRegions(x,y)
       regions[key]=x.length+y.length-2*matches.size
       for(const [i,j] of matches)for(const axis of ['x','y','w','h'])
         maxShift=Math.max(maxShift,Math.abs(x[i][axis]-y[j][axis]))
     }
     const keys=l.cast.some((v,i)=>v.key!==r.cast[pairs.get(i)]?.key)
     console.log(JSON.stringify({id,cpu:base.ms,npu:candidate.ms,changes,groups,keys,ocr,regions,maxShift}))
     if(changes.length||groups||keys||ocr||maxShift||Object.values(regions).some(Boolean))process.exitCode=1
   }
 }finally{
   await Promise.all([cpu.close(),split.close(),vision.close()])
 }
}

if(process.argv.length>2)await verify(process.argv.slice(2))

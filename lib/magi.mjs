// Local inference for the seven Magi ONNX graphs. No remote model code.
// Input and output conventions follow ragavsachdeva/magi at 15ad498.
import assets from './magi-assets.json' with {type:'json'}
import {cache} from './cache.mjs'
import * as ort from 'onnxruntime-node'
import {createCanvas} from '@napi-rs/canvas'
import path from 'node:path'
import {spawn,execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
const python=path.resolve(import.meta.dirname,'../runtime/npu/Scripts/python.exe')
const worker=path.join(import.meta.dirname,'portraits.py')
function probePortraits(){
 if(!existsSync(python))return false
 return new Promise(resolve=>execFile(python,['-I',worker,'--probe'],{windowsHide:true,timeout:15000},error=>resolve(!error)))
}
export async function usePortraits(opts,probe=probePortraits){
 return !!(opts.review&&opts.trackCharacters&&opts.npuPortraits!==false&&await probe())
}
import {overlap,clamp} from './vision.mjs'
const sigmoid=x=>1/(1+Math.exp(-x))
const coord=(v,x)=>sigmoid(v+Math.log(clamp(x,.00001,1)/clamp(1-x,.00001,1)))
const tensor=(values,...shape)=>new ort.Tensor('float32',values,shape)
const stats=[[.485,.229],[.456,.224],[.406,.225]]
function imageInput(page,rects,w,h){
 const c=createCanvas(w,h),g=c.getContext('2d')
 const n=w*h,buffer=new Float32Array(rects.length*n*3)
 g.imageSmoothingQuality='medium'
 for(const [j,{x,y,w:width,h:height}] of rects.entries()){
   g.drawImage(page,x,y,width,height,0,0,w,h)
   const pixels=g.getImageData(0,0,w,h).data
   for(let channel=0;channel<3;channel++){
     const [mean,std]=stats[channel],offset=(j*3+channel)*n
     for(let i=0;i<n;i++)buffer[offset+i]=(pixels[i*4+channel]/255-mean)/std
   }
 }
 return tensor(buffer,rects.length,3,h,w)
}
function suppress(boxes){
 const out=[]
 for(const b of boxes.sort((a,b)=>b.score-a.score)){
   if(out.some(a=>overlap(a,b)>.79*Math.min(a.w*a.h,b.w*b.h)))continue
   out.push(b)
 }
 return out
}
export function unpack(W,H,box,ref,logits){
 const groups=[[],[],[]]
 for(let i=0;i<300;i++){
   const k=i*3,offset=4*i
   const high=Math.max(logits[k],logits[k+1],logits[k+2])
   const label=logits[k]===high?0:logits[k+1]===high?1:2
   const score=sigmoid(high)
   if(!(score>[.3,.25,.2][label]))continue
   const cx=W*coord(box[offset],ref[2*i]),cy=H*coord(box[offset+1],ref[2*i+1])
   const dw=W*sigmoid(box[offset+2])/2,dh=H*sigmoid(box[offset+3])/2
   const x=Math.max(0,Math.floor(cx-dw)),y=Math.max(0,Math.floor(cy-dh))
   const w=Math.min(W,Math.ceil(cx+dw))-x,h=Math.min(H,Math.ceil(cy+dh))-y
   if(w>=4&&h>=4)groups[label].push({x,y,w,h,score:+score.toFixed(3),i})
 }
 return groups.map(suppress)
}
class Portraits {
 constructor(dir){
   const child=this.child=spawn(python,['-I',worker,path.resolve(dir,'crop-full.onnx')],
     {windowsHide:true,stdio:['pipe','pipe','inherit']})
   this.closed=new Promise(resolve=>child.once('close',resolve))
   const failed=err=>{this.error=err;child.kill()}
   child.once('error',failed)
   child.stdin.on('error',failed)
   this.read=child.stdout[Symbol.asyncIterator]()
 }
 async encode(input){
   if(this.error)throw this.error
   const n=input.dims[0],output=new Float32Array(n*768),bytes=Buffer.from(output.buffer)
   this.child.stdin.write(Buffer.from([n]))
   this.child.stdin.write(Buffer.from(input.data.buffer,input.data.byteOffset,input.data.byteLength))
   for(let offset=0;offset<bytes.length;){
     const {value,done}=await this.read.next()
     if(done||value.length>bytes.length-offset)throw Error('NPU character recognition stopped. Check the Intel NPU and OpenVINO installation.')
     offset+=value.copy(bytes,offset)
   }
   return output
 }
 async close(){
   this.child.stdin.end()
   await this.closed
 }
}
export class Magi{
 constructor(folder,opts){
   this.dir=path.join(folder,'magi');this.opts=opts;this.sessions=new Map()
 }
 async run(name,feeds,fetches){
   if(!this.sessions.has(name)){
     const options={executionMode:'sequential',intraOpNumThreads:this.opts.trackingThreads||Math.min(4,this.opts.threads||4),interOpNumThreads:1,
       extra:{session:{'intra_op.allow_spinning':'0','inter_op.allow_spinning':'0'}},logSeverityLevel:3,executionProviders:['cpu']}
     this.sessions.set(name,await ort.InferenceSession.create(path.join(this.dir,name+'.onnx'),options))
   }
   return this.sessions.get(name).run(feeds,fetches||this.sessions.get(name).outputNames)
 }
 async vector(name,input,output){
   const data=await this.run(name,input)
   try{return data[output].data.slice()}finally{for(const t of Object.values(data))t.dispose()}
 }
 store(folder,id,portraits=this.opts.npuPortraits){
   return cache(folder,'track',[id,this.opts.vision,this.opts.adapter,portraits===true?'ort-portraits-v2':false],Object.keys(assets).map(f=>'models/magi/'+f))
 }
 async extract(folder,id,page){
   const store=this.store(folder,id),saved=store.get()
   if(saved)return saved
   const {people,texts,panels,relation}=await this.detect(await page())
   const scores=await this.match(people,people,relation)
   const n=people.length
   const affinity=people.map((_,i)=>people.map((_,j)=>+sigmoid((scores[i*n+j]+scores[j*n+i])/2).toFixed(3)))
   const tracks={people:people.map(({token,vec,...p})=>({...p,appearance:Buffer.from(vec.buffer,vec.byteOffset,vec.byteLength).toString('base64')})),texts,panels,affinity}
   store.put(tracks)
   return tracks
 }
 async detect(page){
   if(this.opts.npuPortraits===true)this.portraits??=new Portraits(this.dir)
   const W=page.width,H=page.height,scale=Math.min(800/Math.min(W,H),1333/Math.max(W,H))
   const w=Math.round(W*scale),h=Math.round(H*scale)
   const pixel_values=imageInput(page,[{x:0,y:0,w:W,h:H}],w,h)
   // Use the same detector on both paths before rounding region coordinates.
   let tokens,ref,pixel_mask,out
   try{
     pixel_mask=new ort.Tensor('int64',new BigInt64Array(w*h).fill(1n),[1,h,w])
     out=await this.run('detection_transformer',{pixel_values,pixel_mask},['last_hidden_state','reference_points'])
     tokens=out.last_hidden_state.data.slice()
     ref=out.reference_points.data.slice()
   }finally{
     pixel_values.dispose()
     pixel_mask?.dispose()
     if(out)for(const t of Object.values(out))t.dispose()
   }
   const obj_tokens=tensor(tokens.subarray(0,300*256),1,300,256)
   const box=await this.vector('bbox_predictor',{obj_tokens},'pred_boxes')
   const logits=await this.vector('class_labels_classifier',{obj_tokens},'class_logits')
   const [people,texts,panels]=unpack(W,H,box,ref,logits)
   const get=k=>tokens.subarray(k*256,(k+1)*256)
   if(people.length>64||texts.length>140)throw Error('Excessive number of character regions')
   const n=people.length,m=texts.length
   const scoreText=async()=>{
     if(m){
       const rows=new Float32Array(m*256)
       texts.forEach((v,j)=>rows.set(get(v.i),256*j))
       const dialog=await this.vector('is_this_text_a_dialogue',{text_tokens:tensor(rows,m,256)},'dialogue_scores')
       texts.forEach((v,j)=>v.dialog=+sigmoid(dialog[j]).toFixed(3))
       if(n){
         const pairs=new Float32Array(m*n*768)
         for(let i=0;i<m;i++)for(let j=0;j<n;j++){
           const pos=(i*n+j)*768
           pairs.set(get(texts[i].i),pos);pairs.set(get(people[j].i),pos+256);pairs.set(get(301),pos+512)
         }
         const scores=await this.vector('text_character_matching_head',{pair_tokens:tensor(pairs,n*m,768)},'affinity_scores')
         for(const [i,t] of texts.entries())t.links=people.map((_,j)=>+sigmoid(scores[i*n+j]).toFixed(3))
       }
     }
   }
   const encodePeople=async()=>{
     for(let start=0;start<n;start+=6){
       const crops=people.slice(start,start+6)
       const input=imageInput(page,crops,224,224)
       const vec=this.portraits?await this.portraits.encode(input):await this.vector('crop-full',{pixel_values:input},'cls_embeddings')
       crops.forEach((p,k)=>{p.vec=vec.slice(k*768,k*768+768);p.token=get(p.i).slice()})
     }
   }
   if(this.portraits){
     const tasks=await Promise.allSettled([scoreText(),encodePeople()])
     for(const task of tasks)if(task.status==='rejected')throw task.reason
   }else{
     await scoreText()
     await encodePeople()
   }
   return {people,texts,panels,relation:get(300).slice()}
 }
 async match(left,right,relation){
   const m=left.length,n=right.length
   if(!m||!n)return []
   const pairs=new Float32Array(n*m*2304)
   for(let i=0;i<m;i++)for(let j=0;j<n;j++){
     const pos=2304*(i*n+j),a=left[i],b=right[j]
     pairs.set(a.token,pos);pairs.set(a.vec,pos+256);pairs.set(b.token,pos+1024);pairs.set(b.vec,pos+1280);pairs.set(relation,pos+2048)
   }
   return this.vector('character_character_matching_head',{pair_tokens:tensor(pairs,n*m,2304)},'affinity_scores')
 }
 async close(){
   await this.portraits?.close()
   this.portraits=null
   for(const s of this.sessions.values())await s.release()
   this.sessions.clear()
 }
}

import {similarGlyphs} from './lexicon.mjs'
import {gpuWait} from './gpu-usage.mjs'
import {incremental,singleTile} from './incremental.mjs'
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as ort from 'onnxruntime-node';
import {createCanvas,loadImage} from '@napi-rs/canvas';

const side=1024, N=side*side;
export const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export const expand=(r,d,W,H)=>{
  const x=clamp(Math.floor(r.x-d),0,W-1),y=clamp(Math.floor(r.y-d),0,H-1);
  return {x,y,w:Math.max(1,Math.min(W,Math.ceil(r.x+r.w+d))-x),h:Math.max(1,Math.min(H,Math.ceil(r.y+r.h+d))-y)};
};
// A long rule before vertical text can look like extra digits after resizing.
// Only change the recognition crop. Cleanup still needs the full box.
export function textCrop(page,r){
  const {x,y,w,h}=r
  if(w<14||h<3*w||w>page.width*.15)return r
  const rows=Math.min(h,Math.ceil(8*w))
  const px=page.getContext('2d').getImageData(x,y,w,rows).data
  let first=-1,left=w,right=-1,end=-1
  for(let j=0;j<rows;j++){
    let lo=w,hi=-1
    for(let i=0;i<w;i++){
      const k=(j*w+i)*4
      if(px[k]+px[k+1]+px[k+2]<435){lo=Math.min(lo,i);hi=i}
    }
    if(hi<0){
      if(first<0){if(j>w*.25)return r;continue}
      if(j-first<2*w)return r
      if(end<0)end=j
      if(j-end>w*.4)return r
      continue
    }
    if(end>=0){
      if(h-j<w*.8)return r
      // Require a separate, wider glyph below the rule.
      if(hi-lo>w*.42)return {x,y:y+end,w,h:h-end}
      if(j-end>w*.65)return r
      continue
    }
    if(first<0)first=j
    left=Math.min(left,lo);right=Math.max(right,hi)
    if(left<w*.35||right>w*.65||right-left+1>w*.16)return r
  }
  return r
}
export function overlap(a,b) {
  return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
    Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
}
export function planar(ctx,w,h,mono=false) {
  const N=w*h, px=ctx.getImageData(0,0,w,h).data, floats=new Float32Array(N*3);
  for(let i=0;i<N;i++){
    const j=i*4;
    if(mono) floats[i]=floats[N+i]=floats[2*N+i]=(px[j]*.299+px[j+1]*.587+px[j+2]*.114)/127.5-1;
    else {floats[i]=px[j]/255; floats[N+i]=px[j+1]/255; floats[2*N+i]=px[j+2]/255;}
  }
  return floats;
}
export async function makePage(files) {
  const imgs=[];
  for(const file of files) {
    if(!/\.(jpe?g|webp|png)$/i.test(file))throw Error('Use JPEG, WebP or PNG images.');
    if(fs.statSync(file).size>64*1024**2)throw Error('Image exceeds 64 MiB.');
    const im=await loadImage(fs.readFileSync(file));imgs.push(im);
  }
  const W=Math.max(...imgs.map(im=>im.width)),H=imgs.reduce((n,im)=>n+im.height,0);
  if(W*H>28e6 || H>15500 || W>15500 || W<32 || H<32)throw Error('Use a regular single page up to 28 megapixels. Split tall strips into separate pages.');
  if(imgs.some(im=>im.width<W*.92))throw Error('The parts have different widths. Supply matching screenshots in top to bottom order.');
  const c=createCanvas(W,H),g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,W,H);
  let y=0; for(let im of imgs){g.drawImage(im,W-im.width,y);y+=im.height;}return c;
}
export function split(r,seg,depth=0) {
  const {x,y,w,h}=r, vertical=h>=w, L=vertical?h:w, B=vertical?w:h;
  if(depth>=4 || L<55)return [r];
  const hist=new Int32Array(L);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)if(seg[(y+j)*side+x+i]>.39)hist[vertical?j:i]++;
  let best=0,center=0,last=-1,first=-1;
  for(let i=0;i<L;i++)if(hist[i]>=Math.max(1,Math.floor(B*.015))){
    if(first<0)first=i;
    const dist=i-last-1;
    if(last>8 && last-first>=9 && i<L-10 && dist>best){best=dist;center=last+Math.floor(dist/2)+1;}
    last=i;
  }
  if(best<Math.max(11,Math.min(25,B*.26),L*.078))return [r];
  let a=vertical?{...r,h:center}:{...r,w:center};
  let b=vertical?{...r,y:y+center,h:h-center}:{...r,x:x+center,w:w-center};
  return [a,b].flatMap(b=>split(b,seg,depth+1));
}
function trim(r,seg){
  let x=side,y=side,X=0,Y=0;
  let p=expand(r,3,side,side);
  for(let j=p.y;j<p.y+p.h;j++)for(let i=p.x;i<p.x+p.w;i++)if(seg[j*side+i]>.38){
    x=Math.min(x,i);y=Math.min(y,j);X=Math.max(X,i);Y=Math.max(Y,j);
  }
  return X-x>4 && Y-y>5?{...r,x,y,w:X-x+1,h:Y-y+1}:r;
}
// Propose sound effects and marginalia separately. Unconfirmed art stays visible.
function residuals(seg,used){
  const n=256, mark=new Uint8Array(n*n);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++)if(seg[j*side+i]>.53) mark[(j>>2)*n+(i>>2)]++;
  for(const r of used){
    const t=expand(r,6,side,side);
    for(let j=t.y>>2;j<(t.y+t.h)/4;j++)mark.fill(0,j*n+(t.x>>2),j*n+Math.ceil((t.x+t.w)/4));
  }
  const list=[];
  for(let q=0;q<mark.length;q++)if(mark[q]){
    const todo=[q]; let lo=n,hi=0,top=n,bot=0,total=mark[q];mark[q]=0;
    while(todo.length){const t=todo.pop(),x=t%n,y=t>>8;
      lo=Math.min(lo,x);hi=Math.max(hi,x);top=Math.min(top,y);bot=Math.max(bot,y);
      for(let j=Math.max(0,y-2);j<=Math.min(y+2,n-1);j++)for(let i=Math.max(0,x-2);i<=Math.min(x+2,n-1);i++){
        const k=j*n+i;if(mark[k]){todo.push(k);total+=mark[k];mark[k]=0;}
      }
    }
    const b={x:lo*4,y:top*4,w:4*(hi-lo+1),h:4*(bot-top+1),conf:0,extra:true};
    if(total>=48 && Math.max(b.w,b.h)>=15 && total/(b.w*b.h)>.055 &&
        !used.some(r=>overlap(r,b)>.1*Math.min(r.w*r.h,b.w*b.h)))list.push(b);
  }
  return list.sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,18);
}
// Recursively partition whitespace. For manga, separated strips run from the right.
export function readingOrder(items) {
  if(items.length<2)return items;
  const cuts=[];for(let [axis,len] of [['y','h'],['x','w']]){
    let list=[...items].sort((a,b)=>a[axis]-b[axis]),end=list[0][axis]+list[0][len],gap=-1,at=-1,rank=-1;
    for(let i=1;i<list.length;i++){
      const score=(list[i][axis]-end)*Math.sqrt(i*(list.length-i));if(score>rank){rank=score;gap=list[i][axis]-end;at=i}
      end=Math.max(end,list[i][axis]+list[i][len]);
    }
    if(at>0 && gap>=0){
      const parts=[list.slice(0,at),list.slice(at)];if(axis==='x')parts.reverse();
      cuts.push({axis,gap,parts});
    }
  }
  if(cuts.length){
    const c=cuts.length===2 && cuts[0].gap<.15*Math.max(...items.map(a=>a.h)) && cuts[1].gap>3.5*cuts[0].gap?cuts[1]:cuts[0];
    return c.parts.flatMap(readingOrder);
  }
  return [...items].sort((a,b)=>a.y-b.y||b.x-a.x);
}
export function cpuBudget(key,opts,cores,free,load){
  const normal=opts.threads||4;
  const target=key==='lama-manga'?opts.repairThreads:key==='encoder_model'||key==='decoder_model'?opts.ocrThreads:normal;
  if(opts.threadBudget&&Number.isInteger(target))return Math.min(target,opts.threadBudget,cores);
  if(!Number.isInteger(target)||target<1||free<4*1024**3||load>.45)return normal;
  return Math.min(target,Math.max(normal,Math.floor(cores/2)));
}
function ticks(){
  const clocks=os.cpus().map(c=>c.times);
  return {idle:clocks.reduce((s,t)=>s+t.idle,0),total:clocks.reduce((s,t)=>s+Object.values(t).reduce((a,b)=>a+b,0),0)};
}
export class Vision {
  constructor(modelDir,opts={}) {
    this.dir=modelDir;this.opts=opts;this.sessions={};this.backends={};
    this.threads=opts.threads||Math.min(4,os.availableParallelism());
    this.start=ticks();
    this.vocab=fs.readFileSync(path.join(modelDir,'vocab.txt'),'utf8').split(/\r?\n/);
    this.confusable=new Map(Object.entries(similarGlyphs).map(([k,v])=>[this.vocab.indexOf(k),this.vocab.indexOf(v)]))
  }
  async session(key,forceCPU=false){
    if(this.sessions[key])return this.sessions[key];
    const fn=path.join(this.dir,key+'.onnx');
    const useGPU=!forceCPU && (key==='comic-text-detector'||key==='encoder_model'&&this.opts.gpuOCR!==false) && process.platform==='win32' && this.opts.vision==='dml'
      && ort.listSupportedBackends().some(b=>b.name==='dml');
    const now=ticks(),load=1-(now.idle-this.start.idle)/Math.max(1,now.total-this.start.total);
    const threads=cpuBudget(key,this.opts,os.availableParallelism(),os.freemem(),load);
    const base={executionMode:'sequential',intraOpNumThreads:threads,interOpNumThreads:1,
      extra:{session:{'intra_op.allow_spinning':'0','inter_op.allow_spinning':'0'}}};
    if(key==='decoder_model'&&!forceCPU&&!this.fullDecoder&&this.opts.incrementalOCR!==false){
      try{
        const decoder=await incremental(fs.readFileSync(fn),{...base,executionProviders:['cpu']})
        if(decoder){
          this.backends[key]='CPU ('+threads+' threads, incremental)'
          return this.sessions[key]=decoder
        }
      }catch(e){console.warn('Using full OCR decoder.',e.message.slice(0,160))}
      this.fullDecoder=true
    }
    if(key==='lama-manga'&&!forceCPU&&!this.dynamicTile){
      try{
        const model=singleTile(fs.readFileSync(fn))
        if(model){
          const session=await ort.InferenceSession.create(model,{...base,executionProviders:['cpu']})
          this.backends[key]='Single tile CPU ('+threads+' threads)'
          return this.sessions[key]=session
        }
      }catch(e){console.warn('Using dynamic repair model.',e.message.slice(0,160))}
      this.dynamicTile=true
    }
    if(useGPU)try{
      this.sessions[key]=await ort.InferenceSession.create(fn,{...base,enableMemPattern:false,logSeverityLevel:3,
        executionProviders:[{name:'dml',deviceId:this.opts.adapter??0},'cpu']});
      this.backends[key]='DirectML requested, adapter '+(this.opts.adapter??0);return this.sessions[key];
    }catch(err){console.warn('DirectML could not load '+key+'. Using CPU. '+err.message.slice(0,180));}
    this.backends[key]='CPU ('+threads+' threads)';
    return this.sessions[key]=await ort.InferenceSession.create(fn,{...base,executionProviders:['cpu']});
  }
  async run(key,args,fetches) {
    const s=await this.session(key);
    const delay=this.backends[key]?.startsWith('DirectML')&&gpuWait(this.opts.gpuName,this.opts.gpuUsagePercent)
    if(delay)await delay
    try{return await s.run(args,fetches||s.outputNames);}
    catch(e){
      if(this.backends[key]?.startsWith('CPU'))throw e;
      console.warn('Retrying '+key+' on CPU. '+e.message.slice(0,120));
      if(key==='lama-manga')this.dynamicTile=true;
      await s.release();delete this.sessions[key];
      return (await this.session(key,true)).run(args,fetches||s.outputNames);
    }
  }
  async detect(page) {
    const W=page.width,H=page.height,s=side/Math.max(W,H),ox=Math.floor((side-W*s)/2),oy=Math.floor((side-H*s)/2);
    const c=createCanvas(side,side),ctx=c.getContext('2d');ctx.fillStyle='#777';ctx.fillRect(0,0,side,side);
    ctx.imageSmoothingQuality='high';ctx.drawImage(page,ox,oy,W*s,H*s);
    const input=planar(ctx,side,side), output=await this.run('comic-text-detector',{images:new ort.Tensor('float32',input,[1,3,side,side])},['blk','seg']);
    const blk=output.blk.data,seg=output.seg.data,boxes=[];
    for(let i=0;i<blk.length;i+=7){
      const conf=blk[i+4]*Math.max(blk[i+5],blk[i+6]);
      if(conf<(this.opts.threshold??.41))continue;
      const w=blk[i+2],h=blk[i+3],x=blk[i]-w/2,y=blk[i+1]-h/2;
      if(w<6||h<6||x+w<=ox||y+h<=oy||x>=ox+W*s||y>=oy+H*s)continue;
      boxes.push({...expand({x,y,w,h},0,side,side),conf});
    }
    const keep=[];
    for(let b of boxes.sort((a,b)=>b.conf-a.conf)){
      if(!keep.some(a=>{let ov=overlap(a,b);return ov/(a.w*a.h+b.w*b.h-ov)>.4||ov/Math.min(a.w*a.h,b.w*b.h)>.76;}))keep.push(b);
    }
    let blocks=readingOrder(keep).flatMap((r,origin)=>split({...r,origin},seg)).map(r=>trim(r,seg));
    // Adjacent vertical bubbles can be detected twice, once as a pair.
    for(const a of blocks)for(const b of blocks){
      if(a===b||a.w<=b.w||a.h<b.h*.63||overlap(a,b)<.42*b.w*b.h)continue;
      if(b.x<=a.x+Math.max(4,.2*a.w) && a.x+a.w-b.x-b.w>=12){
        const edge=b.x+b.w+2;
        Object.assign(a,trim({...a,x:edge,w:a.x+a.w-edge},seg));
      }else if(b.x+b.w>=a.x+a.w-.2*a.w&&b.x-a.x>12&&b.x+b.w/2>a.x+a.w*.7){
        const edge=b.x-2;
        Object.assign(a,trim({...a,w:edge-a.x},seg));
      }
    }
    if(this.opts.effects!==false)blocks.push(...residuals(seg,blocks));
    blocks=blocks.map(r=>({...expand({x:(r.x-ox)/s,y:(r.y-oy)/s,w:r.w/s,h:r.h/s},0,W,H),confidence:+r.conf.toFixed(3),extra:!!r.extra,origin:r.origin}));
    if(blocks.length>95)throw Error('Too many candidate blocks. Check this image or split the page.');
    const text=blocks.filter(r=>!r.extra),extras=blocks.filter(r=>r.extra);
    return {blocks:[...text,...extras],seg,s,ox,oy};
  }
  async ocr(page,blocks){
    const S=224,area=S*S;
    const byLength=[...blocks].sort((a,b)=>a.w*a.h-b.w*b.h);
    for(let start=0;start<byLength.length;start+=8) {
      let batch=byLength.slice(start,start+8),n=batch.length,input=new Float32Array(n*3*area);
      batch.forEach((b,i)=>{
        const c=createCanvas(S,S),g=c.getContext('2d'),d=clamp(Math.round(.035*Math.min(b.w,b.h)),2,9);
        const box=expand(b,d,page.width,page.height);
        const r=b.reverse?box:textCrop(page,box);
        g.imageSmoothingQuality='high';g.drawImage(page,r.x,r.y,r.w,r.h,0,0,S,S);
        const pixels=planar(g,S,S,true)
        if(b.reverse)for(let j=0;j<pixels.length;j++)pixels[j]=-pixels[j]
        input.set(pixels,i*3*area);
      });
      const {last_hidden_state:state}=await this.run('encoder_model',{pixel_values:new ort.Tensor('float32',input,[n,3,S,S])});
      const decoder=await this.session('decoder_model')
      try{await this.decode(batch,state,decoder)}
      catch(e){
        if(!decoder.begin)throw e
        console.warn('Retrying OCR with full context.',e.message.slice(0,160))
        await decoder.release()
        delete this.sessions.decoder_model
        this.fullDecoder=true
        for(const b of batch)delete b.truncated
        await this.decode(batch,state,await this.session('decoder_model',true))
      }finally{state.dispose()}
    }
    return blocks;
  }
  async decode(batch,state,decoder){
    this.confusable??=new Map(Object.entries(similarGlyphs).map(([k,v])=>[this.vocab.indexOf(k),this.vocab.indexOf(v)]))
      const n=batch.length,next=decoder.begin&&await decoder.begin(state,n)
      let alive=batch.map((b,i)=>({i,b,t:[2],p:[]})), hidden=state, previous=n;
      for(let k=1;k<=100 && alive.length;k++){
        if(!next&&alive.length!==previous){
          const chunk=197*768,a=new Float32Array(chunk*alive.length);
          alive.forEach((v,i)=>a.set(state.data.subarray(v.i*chunk,(v.i+1)*chunk),i*chunk));
          hidden=new ort.Tensor('float32',a,[alive.length,197,768]);previous=alive.length;
        }
        const logits=next?await next(alive,k):(await this.run('decoder_model',{
          input_ids:new ort.Tensor('int64',BigInt64Array.from(alive.flatMap(x=>x.t),BigInt),[alive.length,k]),
          encoder_hidden_states:hidden
        })).logits;
        const V=logits.dims[2],data=logits.data;
        for(let i=0;i<alive.length;i++){
          const a=alive[i],off=((i+1)*logits.dims[1]-1)*V;
          let best=-Infinity,idx=3;
          for(let j=0;j<V;j++){if(data[off+j]>best){best=data[off+j];idx=j}}
          let sum=0,second=-1,score=best-2
          for(let j=0;j<V;j++)if(data[off+j]>best-16){
            sum+=Math.exp(data[off+j]-best)
            if(j!==idx&&data[off+j]>score){second=j;score=data[off+j]}
          }
          if(k===1)delete a.b.ocrAlternatives
          // Similar kana may also occupy the second slot.
          const similar=this.confusable.get(idx)
          if(similar>=0){second=similar;score=data[off+similar]}
          if(second>=0&&Math.exp(score-best)/sum>=.12&&/^[一-龯カガロエタ]$/.test(this.vocab[idx])&&/^[一-龯]$/.test(this.vocab[second])){
            const prefix=a.t.slice(1).map(t=>this.vocab[t]).join('').replace(/##/g,'').replace(/\[(?:UNK|PAD|CLS|SEP)\]/g,'').trimStart()
            ;(a.b.ocrAlternatives??=[]).push([prefix,this.vocab[idx],this.vocab[second]])
          }
          a.p.push(1/Math.max(1,sum));
          const rep=k>10 && a.t.slice(-4).every((z,t)=>z===a.t[k-8+t]);
          // A printed rule can span several character cells. Let the decoder
          // finish the punctuation, but bound a genuine run of repeated marks.
          const rule=rep&&/^[―ー—]$/u.test(this.vocab[a.t[k-1]])&&
            a.t.slice(-8).every(id=>id===a.t[k-1])&&
            (k<16||!a.t.slice(-16).every(id=>id===a.t[k-1]))
          if(idx===3 || k===100 || (rep&&!rule)){
            a.b.jp=a.t.slice(1).map(t=>this.vocab[t]||'').join('').replace(/##/g,'').replace(/\[(?:UNK|PAD|CLS|SEP)\]/g,'').trim();
            a.b.ocrScore=+(a.p.reduce((p,v)=>p+v,0)/a.p.length).toFixed(3);
            // A weak trailing comma can hide an otherwise reliable clause.
            // Keep the original OCR score for every recognition decision.
            delete a.b.clearClause
            delete a.b.endScore
            // Score the first mark in a repeated ending. The decoder can
            // predict a copy confidently even when the first mark is wrong.
            const ending=a.b.jp.match(/(\p{P})\1+$/u)
            if(ending&&idx===3&&a.t.length===a.b.jp.length+2)
              a.b.endScore=a.p.at(-ending[0].length-1)
            if(idx===3&&a.b.ocrScore<.96&&/^[ぁ-龯ー]{2,}[、，,]$/u.test(a.b.jp)&&
               a.t.length===a.b.jp.length+2&&a.p.slice(1,-2).every(p=>p>=.96))
              a.b.clearClause=a.b.jp
            // A predicted separator completes the reading, even after a repeated phrase.
            if(idx!==3)a.b.truncated=true;
            else delete a.b.truncated;
            a.done=true;
          }else a.t.push(idx);
        }
        logits.dispose();alive=alive.filter(a=>!a.done);
      }
  }
  async close(){for(const s of Object.values(this.sessions))await s.release();this.sessions={};}
}

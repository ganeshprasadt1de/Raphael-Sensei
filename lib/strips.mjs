import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {createDeflate} from 'node:zlib'
import {pipeline} from 'node:stream/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {chunk} from './png.mjs'
import {readJSON,writeJSON} from './story.mjs'
import {safeName} from './shelf.mjs'

const regular=f=>fs.lstatSync(f,{throwIfNoEntry:false})?.isFile()
const stamp=s=>[s.size,s.mtimeMs]
const natural=new Intl.Collator('en',{numeric:true})
function dimensions(file){
  const fd=fs.openSync(file,'r'),h=Buffer.alloc(26)
  try{
    if(fs.readSync(fd,h)!==26||h.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('Invalid PNG: '+file)
    return {file,w:h.readUInt32BE(16),h:h.readUInt32BE(20),type:h[25]}
  }finally{fs.closeSync(fd)}
}

// Encode a page at a time. A chapter can exceed the canvas height limit.
export async function stitch(files,target){
  const pages=files.map(dimensions)
  const width=pages.reduce((w,p)=>Math.max(w,p.w),0),height=pages.reduce((h,p)=>h+p.h,0)
  if(!width||!height||height>0x7fffffff||pages.some(p=>!p.w||!p.h||p.w*p.h>100e6))throw Error('Invalid chapter dimensions.')
  const gray=pages.every(p=>p.type===0),channels=gray?1:4
  const head=Buffer.alloc(13)
  head.writeUInt32BE(width);head.writeUInt32BE(height,4);head[8]=8;head[9]=gray?0:6
  async function* rows(){
    for(const p of pages){
      const image=await loadImage(p.file)
      if(image.width!==p.w||image.height!==p.h)throw Error('Page changed while exporting.')
      const canvas=createCanvas(p.w,p.h),ctx=canvas.getContext('2d')
      ctx.drawImage(image,0,0)
      const left=Math.floor((width-p.w)/2),stride=1+width*channels
      for(let y=0;y<p.h;y+=64){
        const n=Math.min(64,p.h-y),data=ctx.getImageData(0,y,p.w,n).data
        const part=Buffer.alloc(n*stride,255)
        for(let i=0;i<n;i++){
          part[i*stride]=0
          const off=i*stride+1+left*channels
          if(gray)for(let x=0;x<p.w;x++)part[off+x]=data[(i*p.w+x)*4]
          else part.set(data.subarray(i*p.w*4,(i+1)*p.w*4),off)
        }
        yield part
      }
      canvas.width=canvas.height=1
    }
  }
  async function* png(source){
    yield Buffer.from('89504e470d0a1a0a','hex')
    yield chunk('IHDR',head)
    for await(const data of source)yield chunk('IDAT',data)
    yield chunk('IEND',Buffer.alloc(0))
  }
  const temp=path.join(path.dirname(target),'.'+randomUUID()+'.tmp')
  try{
    if(pages.length===1)fs.copyFileSync(files[0],temp,fs.constants.COPYFILE_EXCL)
    else await pipeline(rows(),createDeflate({level:2}),png,fs.createWriteStream(temp,{flags:'wx'}))
    fs.renameSync(temp,target)
  }finally{fs.rmSync(temp,{force:true})}
}

export async function exportChapters({base,output,cache},selection=null){
  const numbers=readJSON(path.join(base,'series.json')).chapterNumbers||{}
  const dir=path.join(base,'output'),groups=new Map()
  if(!fs.existsSync(dir))return
  const edits=path.join(dir,'edited'),useEdits=fs.lstatSync(edits,{throwIfNoEntry:false})?.isDirectory()
  for(const name of fs.readdirSync(dir).sort(natural.compare)){
    const match=name.match(/^(.+)-[a-f0-9]{7}-(fast|quality)\.png$/)
    if(!match||!regular(path.join(dir,name)))continue
    const [,stem,mode]=match,archive=stem.match(/^(.*)-([0-9a-f]{12})-(\d{4})$/)
    const key=archive?.[1]||'Loose pages'
    if(selection&&(selection.mode!==mode||selection.key!==undefined&&selection.key!==key))continue
    const folder=archive?stem.slice(0,-5):null
    const meta=path.join(dir,name.slice(0,-4)+'.json')
    const loose=!archive&&regular(meta)?readJSON(meta).chapterFolder:null
    const id=JSON.stringify([folder,loose||null,mode])
    if(!groups.has(id))groups.set(id,{folder,mode,title:loose||key,pages:[]})
    const edited=path.join(edits,name)
    groups.get(id).pages.push({stem,file:useEdits&&regular(edited)?edited:path.join(dir,name)})
  }
  const index=path.join(base,'strips.json'),known=readJSON(index,{})
  for(const [id,{folder,mode,title,pages}] of groups){
    if(folder&&fs.existsSync(path.join(cache,folder,'.complete'))){
      const expected=fs.readdirSync(path.join(cache,folder)).filter(f=>/\.(jpe?g|png|webp)$/i.test(f)).sort(natural.compare)
      if(!expected.length||expected.length!==pages.length||expected.some((f,i)=>path.parse(f).name!==pages[i].stem))continue
    }
    const files=pages.map(p=>p.file)
    const digest=createHash('sha256').update(JSON.stringify(files.map(f=>[path.relative(dir,f),...stamp(fs.statSync(f))]))).digest('hex')
    const prior=known[id],label=title.match(/(?:^|[ _.-])(?:chapter|ch)[ _.-]*(\d+(?:[._-]\d+)*)$/i)
    const subset=folder&&pages.some((p,i)=>Number(p.stem.slice(-4))!==i+1)
    const corrected=folder&&Object.hasOwn(numbers,title)?numbers[title]:''
    const name=safeName(corrected?'Chapter '+corrected:subset?'Selected pages '+title:label?'Chapter '+label[1]:title)+' ('+(mode==='fast'?'Fast':'Quality')+')'
    let target,previous
    if(prior&&path.basename(prior.name)===prior.name&&prior.name.endsWith('.png')){
      const f=path.join(output,prior.name)
      if(regular(f)&&JSON.stringify(stamp(fs.statSync(f)))===JSON.stringify(prior.stamp)){
        if(prior.name===name+'.png'||(prior.name.startsWith(name+' ')&&/^ \d+\.png$/.test(prior.name.slice(name.length)))){
          if(prior.digest===digest)continue
          target=f
        }else previous=f
      }
    }
    for(let n=1;!target;n++){
      const f=path.join(output,name+(n===1?'':' '+n)+'.png')
      if(!fs.existsSync(f))target=f
    }
    if(previous){
      fs.renameSync(previous,target)
      known[id]={...prior,name:path.basename(target)}
      try{writeJSON(index,known)}catch(e){fs.renameSync(target,previous);throw e}
      if(prior.digest===digest)continue
    }
    await stitch(files,target)
    known[id]={name:path.basename(target),digest,stamp:stamp(fs.statSync(target))}
    writeJSON(index,known)
  }
}

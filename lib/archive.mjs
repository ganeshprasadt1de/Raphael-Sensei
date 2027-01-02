import {archiveStem,comicInfo,parseName} from './names.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import AdmZip from './adm-zip.cjs';
const allowed=/\.(jpe?g|png|webp)$/i;
const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const readDir=d=>fs.readdirSync(d,{withFileTypes:true}).filter(e=>e.isFile()).sort((a,b)=>collator.compare(a.name,b.name));
// Repacking changes ZIP timestamps. Compare ordered page bytes before extracting again.
function samePages(cache,stem,images){
  const number=parseName(stem).number
  for(const entry of fs.readdirSync(cache,{withFileTypes:true})){
    if(!entry.isDirectory()||!/-[a-f0-9]{12}$/.test(entry.name))continue
    const base=entry.name.slice(0,-13)
    if(base!==stem&&(!number||parseName(base).number!==number))continue
    const dir=path.join(cache,entry.name)
    if(!fs.existsSync(path.join(dir,'.complete')))continue
    const pages=readDir(dir).filter(f=>allowed.test(f.name)).map(f=>path.join(dir,f.name))
    if(pages.length!==images.length||pages.some((p,i)=>fs.statSync(p).size!==images[i].header.size))continue
    if(pages.every((p,i)=>fs.readFileSync(p).equals(images[i].getData())))return true
  }
  return false
}
export function importChapters(folder,only,imported,cache=folder){
  let count=0;
  for(const f of readDir(folder).filter(e=>/\.(cbz|zip)$/i.test(e.name))){
    if((only&&only!==f.name)||imported?.has(f.name))continue;
    const input=path.join(folder,f.name);
    if(fs.statSync(input).size>700e6)throw Error('Archive too large. Extract that chapter manually.');
    const bytes=fs.readFileSync(input),id=createHash('sha256').update(bytes).digest('hex').slice(0,12);
    // Archive identity survives a download rename and a corrected chapter label.
    if(fs.readdirSync(cache,{withFileTypes:true}).some(e=>e.isDirectory()&&e.name.endsWith('-'+id)&&fs.existsSync(path.join(cache,e.name,'.complete'))))continue;
    const zip=new AdmZip(bytes,{maxSize:2*1024**3})
    const stem=archiveStem(f.name,comicInfo(zip));
    // Keep trailing volume and chapter numbers for natural sorting.
    const old=stem.slice(0,58)+'-'+id;
    if(fs.existsSync(path.join(cache,old,'.complete')))continue;
    const suffix=stem.match(/(?:chapter|volume|vol|ch)[ ._-]*[0-9][0-9._-]*$/i)?.[0]||stem.match(/[0-9][0-9._-]*$/)?.[0];
    const short=suffix?stem.slice(0,25)+'_'+suffix.slice(-32):stem.slice(0,25)+'_'+stem.slice(-32);
    const file=(stem.length>58?short:stem)+'-'+id;
    const dest=path.join(cache,file);
    if(fs.existsSync(path.join(dest,'.complete')))continue;
    const images=zip.getEntries().filter(e=>!e.isDirectory&&allowed.test(e.entryName)&&!e.entryName.startsWith('__MACOSX/')).sort((a,b)=>collator.compare(a.entryName,b.entryName));
    if(images.length===0)throw Error('No supported images in '+f.name);
    if(images.length>1500||images.some(e=>e.header.size>64*1024**2||e.header.flags&1)||images.reduce((n,e)=>n+e.header.size,0)>1.8e9)throw Error('Use an unencrypted, smaller image archive: '+f.name);
    if(samePages(cache,stem,images))continue
    const work=fs.mkdtempSync(path.join(cache,'.unpacking-'));
    try{
      for(const [i,e] of images.entries()){
        const ext=path.extname(e.entryName).toLowerCase();
        if(!/^\.(?:png|webp|jpe?g)$/.test(ext))continue;
        fs.writeFileSync(path.join(work,file+'-'+String(i+1).padStart(4,'0')+ext),e.getData());
      }
      fs.writeFileSync(path.join(work,'.complete'),id);
      fs.renameSync(work,dest);count+=images.length;
    }finally{if(fs.existsSync(work))fs.rmSync(work,{recursive:true,force:true});}
  }
  return count;
}
export function archiveOut(folder,book,profile){
  const files=readDir(folder).filter(f=>f.name.endsWith('-'+profile+'.png'));
  if(!files.length)throw Error('No matching PNG exports yet.');
  if(files.reduce((n,f)=>n+fs.statSync(path.join(folder,f.name)).size,0)>700e6)throw Error('Export smaller batches at a time.');
  const z=new AdmZip();files.forEach((f,i)=>{
    const edited=path.join(folder,'edited',f.name);
    z.addFile(String(i+1).padStart(4,'0')+'.png',fs.readFileSync(fs.existsSync(edited)?edited:path.join(folder,f.name)));
  });
  // ZIP timestamps differ even when the chapter images are unchanged.
  const prefix=book+'-'+profile+'-';
  const latest=readDir(folder).filter(f=>f.name.startsWith(prefix)&&/^\d+\.cbz$/.test(f.name.slice(prefix.length))).at(-1);
  if(latest){
    const previous=path.join(folder,latest.name);
    try{
      const current=z.getEntries(),old=new AdmZip(previous,{maxSize:2*1024**3}).getEntries();
      if(old.length===current.length&&old.every((e,i)=>e.entryName===current[i].entryName&&
          e.header.size===current[i].getData().length&&e.getData().equals(current[i].getData())))return previous;
    }catch{ /* Keep unreadable exports intact. */ }
  }
  let n=Date.now();
  while(fs.existsSync(path.join(folder,prefix+n+'.cbz')))n++;
  const target=path.join(folder,prefix+n+'.cbz');
  fs.writeFileSync(target,z.toBuffer(),{flag:'wx'});
  return target;
}

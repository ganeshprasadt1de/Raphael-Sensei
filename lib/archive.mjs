import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import AdmZip from 'adm-zip';
const allowed=/\.(jpe?g|png|webp)$/i;
const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const readDir=d=>fs.readdirSync(d,{withFileTypes:true}).filter(e=>e.isFile()).sort((a,b)=>collator.compare(a.name,b.name));
export function importChapters(folder,only,imported){
  let count=0;
  for(const f of readDir(folder).filter(e=>/\.(cbz|zip)$/i.test(e.name))){
    if((only&&only!==f.name)||imported?.has(f.name))continue;
    const input=path.join(folder,f.name);
    if(fs.statSync(input).size>700e6)throw Error('Archive too large. Extract that chapter manually.');
    const bytes=fs.readFileSync(input),id=createHash('sha256').update(bytes).digest('hex').slice(0,12);
    const stem=path.parse(f.name).name;
    // Keep trailing volume and chapter numbers for natural sorting.
    const old=stem.slice(0,58)+'-'+id;
    if(fs.existsSync(path.join(folder,old,'.complete')))continue;
    const suffix=stem.match(/(?:chapter|volume|vol|ch)[ ._-]*[0-9][0-9._-]*$/i)?.[0]||stem.match(/[0-9][0-9._-]*$/)?.[0];
    const short=suffix?stem.slice(0,25)+'_'+suffix.slice(-32):stem.slice(0,25)+'_'+stem.slice(-32);
    const file=(stem.length>58?short:stem)+'-'+id;
    const dest=path.join(folder,file);
    if(fs.existsSync(path.join(dest,'.complete')))continue;
    const zip=new AdmZip(bytes),images=zip.getEntries().filter(e=>!e.isDirectory&&allowed.test(e.entryName)&&!e.entryName.startsWith('__MACOSX/')).sort((a,b)=>collator.compare(a.entryName,b.entryName));
    if(images.length===0)throw Error('No supported images in '+f.name);
    if(images.length>1500||images.some(e=>e.header.size>64*1024**2||e.header.flags&1)||images.reduce((n,e)=>n+e.header.size,0)>1.8e9)throw Error('Use an unencrypted, smaller image archive: '+f.name);
    const work=fs.mkdtempSync(path.join(folder,'.unpacking-'));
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
  const target=path.join(folder,book+'-'+profile+'-'+Date.now()+'.cbz');z.writeZip(target);return target;
}

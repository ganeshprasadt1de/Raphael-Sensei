import fs from 'node:fs';
import path from 'node:path';
import {previous} from './previous.mjs';
import {selected,hash} from './checks.mjs';
import magi from './magi-assets.json' with {type:'json'};
export const reviewFiles=[
 ['runtime/reviewer.zip',31192062,'9b0bebed85db1b713fcd82ebb3fa97247a74fe83b30001db1e209c2c9dc03b9b'],
 ['models/mmproj-Qwen3VL-8B-Instruct-F16.gguf',1159029824,'ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38'],
 ['models/Qwen3VL-8B-Instruct-Q4_K_M.gguf',5027784800,'67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2']
];
export const cudaFiles=[
 ['cudart-llama-bin-win-cuda-13.5-x64.zip',426314199,'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba'],
 ['llama-b13728-bin-win-cuda-13.5-x64.zip',229816881,'f1b0009dc3be1e39ed796b6167e9a4a15067715cc5d008fbee01216a6ec0bbe9']
];
export function units(n){
 if(n<1000)return n+' B';
 const exp=n>=1e9?3:n>=1e6?2:1;
 return (n/1000**exp).toFixed(2)+' '+['','KB','MB','GB'][exp];
}
export function inventory(mode,cuda=false){
 const rows=selected(mode).map(([name,d])=>['models/'+name,d.size,d.sha256,'Translation and image models']);
 if(mode!=='fast'){
   rows.push(...reviewFiles.map(r=>[...r,'Visual review']));
   for(const [name,d] of Object.entries(magi))rows.push(['models/magi/'+name,d.size,d.sha256,'Character recognition']);
   if(cuda)rows.push(...cudaFiles.map(([n,s,h])=>['runtime/'+n,s,h,'Optional NVIDIA runtime']));
 }
 return rows;
}
const verified=new Map();
function stamp(file){
 const s=fs.statSync(file,{bigint:true});
 return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
}
async function checked(file,digest){
 const key=stamp(file);
 if(verified.get(file)?.key===key)return verified.get(file).digest===digest;
 if(await hash(file)!==digest||stamp(file)!==key)return false;
 verified.set(file,{key,digest});return true;
}
async function reuse(file,size,digest,source){
 if(!source||path.resolve(source)===process.cwd())return;
 const other=path.resolve(source,file);
 if(fs.statSync(other,{throwIfNoEntry:false})?.size!==size)return;
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const tmp=file+'.reuse-'+process.pid;
 try{fs.linkSync(other,tmp);}
 catch(e){
   if(!['EXDEV','EPERM','ENOTSUP','EACCES'].includes(e.code))throw e;
   fs.copyFileSync(other,tmp,fs.constants.COPYFILE_EXCL);
 }
 if(!await checked(tmp,digest)){fs.unlinkSync(tmp);return false;}
 const before=fs.statSync(tmp,{bigint:true});
 fs.renameSync(tmp,file);
 const after=fs.statSync(file,{bigint:true});
 if(before.ino===after.ino&&before.size===after.size&&before.mtimeNs===after.mtimeNs)
   verified.set(file,{key:stamp(file),digest});
 console.log('Reusing '+path.basename(file));return true;
}
export async function plan(mode,cuda,source=process.env.RAPHAEL_REUSE){
 const roots=previous(source),groups=new Map();let total=0,needed=0;
 for(const [file,size,digest,group] of inventory(mode,cuda)){
   if(fs.statSync(file,{throwIfNoEntry:false})?.size!==size||!await checked(file,digest)){
     for(const root of roots)if(await reuse(file,size,digest,root))break;
   }
   const record=groups.get(group)||{total:0,needed:0};
   record.total+=size;total+=size;
   if(fs.statSync(file,{throwIfNoEntry:false})?.size!==size||!await checked(file,digest)){
     const partial=fs.statSync(file+'.part',{throwIfNoEntry:false})?.size||0;
     const missing=partial===size&&await hash(file+'.part')===digest?0:partial<size?size-partial:size;
     record.needed+=missing;needed+=missing;
   }
   groups.set(group,record);
 }
 for(const [name,d] of groups)console.log(name+'   '+units(d.total)+' total, '+units(d.needed)+' remaining');
 console.log('Selected files   '+units(total)+' total. Estimated download   '+units(needed)+'.');
}
export async function ensureFile(file,size,digest,fetch){
 const valid=async f=>fs.statSync(f,{throwIfNoEntry:false})?.size===size&&await checked(f,digest);
 if(await valid(file))return false;
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const part=file+'.part';
 for(let i=0;i<2;i++){
   if(!await valid(part)){
     let length=fs.statSync(part,{throwIfNoEntry:false})?.size||0;
     if(length>=size){fs.unlinkSync(part);length=0;}
     console.log('Downloading '+path.basename(file)+' ('+units(size-length)+')');
     try{fetch(part,length);}
     catch(e){
       if(!i&&length&&[22,33,36].includes(e.status)){fs.rmSync(part,{force:true});continue;}
       throw Error('Download interrupted for '+file+'. Run setup again to resume.');
     }
   }
   if(await valid(part)){fs.renameSync(part,file);return true;}
   fs.rmSync(part,{force:true});
 }
 throw Error('Verification failed for '+file);
}
export function missingModels(mode,root){
 return inventory(mode).filter(([f,size,_,group])=>group!=='Character recognition'&&f.startsWith('models/')&&
   fs.statSync(path.join(root,f),{throwIfNoEntry:false})?.size!==size).map(([f])=>path.basename(f));
}
import AdmZip from './adm-zip.cjs';
import {install} from './update.mjs';

// Runtime distributions contain only flat files. Validate all names before staging.
export async function extractRuntime(archives,dir){
 const files=new Map(),names=new Set()
 let total=0
 for(const file of archives){
   const entries=new AdmZip(file,{maxSize:1024**3}).getEntries()
   if(!entries.length)throw Error('Empty runtime archive.')
   for(const e of entries){
     const name=e.entryName,key=name.toLowerCase(),type=(e.attr>>>16)&0xf000
     if(!/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(name)||
       /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)||
       e.isDirectory||(type&&type!==0x8000)||e.header.flags&1||names.has(key)||
       names.size>=1000||(total+=e.header.size)>1024**3)throw Error('Invalid runtime file.')
     names.add(key)
     files.set(name,()=>e.getData())
   }
 }
 if(!files.size)throw Error('Missing runtime archive.')
 fs.mkdirSync(dir,{recursive:true})
 if(!fs.lstatSync(dir).isDirectory())throw Error('Invalid runtime folder.')
 await install(dir,files,false,()=>{})
}

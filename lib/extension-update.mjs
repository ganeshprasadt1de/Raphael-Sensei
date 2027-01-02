import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import Zip from './adm-zip.cjs'
import {install,compare} from './update.mjs'

const root=path.dirname(import.meta.dirname)
const manifest='manifest.json'
const files=['background.js','reader.js','popup.css','popup.html','popup.js',...[16,32,48,64,128].map(n=>'raphael-'+n+'.png'),manifest]
function identify(bytes){
 const m=JSON.parse(bytes)
 const id=createHash('sha256').update(Buffer.from(m.key||'','base64')).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
 if(m.name!=='Raphael Sensei'||m.manifest_version!==3||m.background?.service_worker!=='background.js'||id!=='nmkahgofdjnfpdebbegneonmjanbjfdd')throw Error('Select an unpacked Raphael Sensei Chrome extension folder.')
 return m.version
}
function regular(dir){
 for(let d=dir;;d=path.dirname(d)){
   if(!fs.lstatSync(d).isDirectory())throw Error('Linked extension folders are unsupported.')
   if(d===path.dirname(d))break
 }
}
function existing(dir){
 regular(dir)
 const file=path.join(dir,manifest)
 if(!fs.lstatSync(file).isFile())throw Error('Invalid manifest.')
 return identify(fs.readFileSync(file))
}
function children(dir,regex){
 try{
   regular(dir)
   return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&regex.test(e.name)).map(e=>path.join(dir,e.name))
 }catch(e){if(e.code==='ENOENT')return [];throw e}
}
export async function syncExtensions(app=root,local=process.env.LOCALAPPDATA,selected){
 const bundle=path.join(app,'lib','chromium.zip')
 if(!selected&&!fs.existsSync(bundle))return []
 const registration=path.join(app,'runtime','browser-folders.json')
 const saved=fs.existsSync(registration)?JSON.parse(fs.readFileSync(registration)):[]
 const dirs=new Set(saved.filter(d=>typeof d==='string'&&path.isAbsolute(d)))
 if(selected){
   selected=path.resolve(selected)
   existing(selected)
   dirs.add(selected)
 }else{
   for(const base of [app,path.dirname(app)])for(const d of children(path.join(base,'Raphael Sensei Extensions'),/^chrome(?:-\d+(?:\.\d+)*)?$/i))dirs.add(d)
   if(local)for(const vendor of ['BraveSoftware/Brave-Browser','Google/Chrome']){
     for(const profile of children(path.join(local,vendor,'User Data'),/^(Default|Profile \d+)$/)){
       for(const d of children(path.join(profile,'UnpackedExtensions'),/^Raphael[- ]Sensei(?:[- _].*)?$/i))dirs.add(d)
     }
   }
 }
 const zip=new Zip(bundle,{maxSize:8*1024**2}),payload=new Map()
 for(const f of files){
   const data=zip.readFile(f)
   if(!data?.length)throw Error('Incomplete browser package.')
   payload.set(f,data)
 }
 const version=identify(payload.get(manifest))
 if(version!==JSON.parse(fs.readFileSync(path.join(app,'package.json'))).version)throw Error('Browser package version mismatch.')
 const results=[]
 for(const dir of selected?[selected]:dirs){
   try{
     if(compare(version,existing(dir))>0){
       await install(dir,payload,false,()=>{})
       results.push(dir)
     }
   }catch(e){
     if(selected)throw e
     if(e.code!=='ENOENT')console.error('Extension update skipped:',dir,e.message)
   }
 }
 if(selected){
   const tmp=registration+'.'+process.pid
   fs.writeFileSync(tmp,JSON.stringify([...dirs]),{flag:'wx'})
   fs.renameSync(tmp,registration)
 }
 return results
}
if(import.meta.main)syncExtensions(root,process.env.LOCALAPPDATA,process.argv[2]).then(dirs=>console.log('Updated browser folders:',dirs.length)).catch(e=>{console.error(e.message);process.exitCode=1})

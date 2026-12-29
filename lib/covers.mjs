import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {startSearch} from './catalog.mjs'
import {validBook,readJSON} from './story.mjs'

const root=path.dirname(import.meta.dirname)
export const coverName=title=>'cover-'+createHash('sha256').update(title).digest('hex').slice(0,32)+'.jpg'
export function coverSource(match){
 if(!Number.isSafeInteger(match?.id)||match.id<=0||typeof match.cover!=='string')return
 const url=match.cover.match(/^https:\/\/s\d+\.anilist\.co\/file\/anilistcdn\/media\/manga\/cover\/(?:medium|large)\/[a-z]*(\d+)(?:-[\w-]+)?\.jpg$/)
 if(url&&Number(url[1])===match.id)return match.cover
}
export async function fetchCover(base,title,enabled){
 if(!enabled()||typeof title!=='string'||!title)return
 const dir=path.join(base,'.cache')
 if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())return
 const file=path.join(dir,coverName(title))
 const old=fs.statSync(file,{throwIfNoEntry:false})
 if(old?.isFile()&&old.size>0&&Date.now()-old.mtimeMs<7*86400000)return
 const state=startSearch(base,title,true,true)
 await state.ready
 const url=coverSource(state.match)
 if(!url||!enabled())return
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(4500)})
 const limit=2*1024**2
 if(!response.ok||!/^image\/jpeg\b/i.test(response.headers.get('content-type'))||
   Number(response.headers.get('content-length'))>limit)throw Error('Invalid cover response')
 const chunks=[]
 let size=0
 for await(const part of response.body){
   if((size+=part.length)>limit)throw Error('Cover too large')
   chunks.push(part)
 }
 const bytes=Buffer.concat(chunks)
 if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Incomplete JPEG')
 const {loadImage}=await import('@napi-rs/canvas')
 const image=await loadImage(bytes)
 if(!image.width||!image.height||image.width*image.height>4000000)throw Error('Invalid cover dimensions')
 if(!enabled()||readJSON(path.join(base,'series.json')).title!==title)return
 const temp=file+'.'+process.pid+'.part'
 fs.writeFileSync(temp,bytes,{flag:'wx'})
 try{fs.renameSync(temp,file)}finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
 return file
}
if(import.meta.main){
 const enabled=()=>readJSON(path.join(root,'settings.json')).webSearch===true
 const books=path.join(root,'books')
 for(const d of fs.readdirSync(books,{withFileTypes:true})){
   if(!enabled())break
   if(!d.isDirectory()||!validBook(d.name)||d.name==='benchmark')continue
   const base=path.join(books,d.name)
   try{
     if(await fetchCover(base,readJSON(path.join(base,'series.json')).title,enabled))console.log(d.name)
   }catch(e){console.error('Cover unavailable:',d.name,e.message)}
 }
}

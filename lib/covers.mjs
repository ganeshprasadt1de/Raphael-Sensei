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
export async function fetchCover(base,title,enabled,refreshed){
 if(!enabled()||typeof title!=='string'||!title)return
 const dir=path.join(base,'.cache')
 if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())return
 const file=path.join(dir,coverName(title))
 const old=fs.statSync(file,{throwIfNoEntry:false})
 if(!refreshed&&old?.isFile()&&old.size>0)return
 const state=refreshed??startSearch(base,title,true,true)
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
export async function refreshContext(books,id,settings){
 if(!id||!validBook(id)||id==='benchmark')throw Error('Select a series.')
 const base=path.join(books,id)
 if(!fs.lstatSync(base).isDirectory())throw Error('Unknown series.')
 const title=readJSON(path.join(base,'series.json')).title
 const requested=settings()
 const jobs=[]
 async function update(novel){
   const provider=novel?'Universe':'AniList'
   const state=startSearch(base,title,true,true,novel,true)
   await state.ready
   if(state.saved===false)return provider+' could not save the result.'
   if(state.status==='retained')return provider+' found no new match. Saved data was kept.'
   if(state.status==='unavailable')return provider+' is unavailable. Saved data was kept.'
   if(state.status==='off')return provider+' could not search this title.'
   if(!novel){
     if(!coverSource(state.match)){
       const file=path.join(base,'.cache',coverName(title))
       if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())fs.unlinkSync(file)
     }else{
       try{
         if(!await fetchCover(base,title,()=>settings().webSearch===true,state))return 'AniList updated. Cover unchanged.'
       }catch{return 'AniList updated. Cover download failed.'}
     }
   }
   return provider+(state.match?' updated.':' found no usable match.')
 }
 if(requested.webSearch===true)jobs.push(update(false))
 if(requested.novelContext===true)jobs.push(update(true))
 if(!jobs.length)return 'Enable AniList or Universe in Settings first.'
 return (await Promise.all(jobs)).join(' ')
}
if(import.meta.main&&process.argv[2]==='--refresh'){
 try{
   console.log(await refreshContext(path.join(root,'books'),process.argv[3],()=>readJSON(path.join(root,'settings.json'))))
 }catch{console.log('Could not refresh this series. Check the folder and settings.');process.exitCode=1}
}else if(import.meta.main){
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

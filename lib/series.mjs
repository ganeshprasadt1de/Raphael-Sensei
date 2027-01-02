import './offline.mjs'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from './adm-zip.cjs'
import {parseName,comicInfo} from './names.mjs'
import {safeName,shelf} from './shelf.mjs'
import {readJSON,writeJSON,validBook} from './story.mjs'

const root=path.dirname(import.meta.dirname),books=path.join(root,'books')
export async function suggest(file,translate){
  let {title}=parseName(file)
  if(/\.(zip|cbz)$/i.test(file)&&fs.statSync(file).size<=700e6){
    const zip=new AdmZip(file,{maxSize:2*1024**3})
    const inner=zip.getEntries().find(e=>!e.isDirectory&&/\.(png|jpe?g|webp)$/i.test(e.entryName))?.entryName
    title=comicInfo(zip).title||title||(inner?.includes('/')?parseName(inner.split('/')[0]).title:'')
  }
  if(!title)return {title:''}
  const source=title
  for(const entry of fs.readdirSync(books,{withFileTypes:true})){
    if(!entry.isDirectory()||!validBook(entry.name))continue
    const base=path.join(books,entry.name),data=readJSON(path.join(base,'series.json'))
    if(!data.title)continue
    if([data.title,data.importName].some(x=>x?.toLowerCase()===title.toLowerCase()))return {title:data.title,source}
    const marker=path.join(base,'shelf.txt')
    const inputs=[path.join(base,'input')]
    if(fs.existsSync(marker)){
      const label=fs.readFileSync(marker,'utf8')
      if(path.basename(label)===label&&label!=='.'&&label!=='..')
        inputs.push(path.resolve(books,fs.existsSync(path.join(books,'.parent-manga'))?'../..':'..','Manga',label,'Input'))
    }
    if(inputs.some(dir=>fs.existsSync(dir)&&fs.readdirSync(dir).some(f=>/\.(zip|cbz)$/i.test(f)&&parseName(f).title.toLowerCase()===title.toLowerCase())))return {title:data.title,source}
  }
  if(translate&&/[ぁ-ヿ一-鿿]/.test(title)){
    const {Translator,MODELS,safe}=await import('./translator.mjs')
    const dir=path.join(root,'models'),profile=['fast','quality'].find(p=>fs.existsSync(path.join(dir,MODELS[p])))
    if(profile){
      const tx=new Translator(dir,{...readJSON(path.join(root,'settings.json')),profile,threads:2})
      try{
        const answer=JSON.parse(await tx.ask('Translate this Japanese manga title into English. Return a JSON array with only the translated title. '+JSON.stringify(safe(title)),110,1))[0]
        if(typeof answer==='string'&&/[a-z]/i.test(answer)&&answer.length<=120&&!/[\x00-\x1fぁ-ヿ一-鿿]/.test(answer))title=answer.trim()
      }catch{}finally{await tx.close()}
    }
  }
  return {title,source}
}

export function rename({id,title,stem,number}){
  if(!validBook(id)||!title?.trim()||title.length>120||/[\x00-\x1f]/.test(title))throw Error('Choose a valid series name.')
  const base=path.join(books,id),file=path.join(base,'series.json'),data=readJSON(file)
  if(!fs.existsSync(file))throw Error('Series unavailable.')
  if(stem&&number&&!/^\d+(?:\.\d+)*$/.test(number))throw Error('Use a chapter number such as 12 or 12.5.')
  const folders=shelf(base),old=path.dirname(folders.input),next=path.join(path.dirname(old),safeName(title))
  const marker=path.join(base,'shelf.txt'),move=title!==data.title&&old!==next
  if(move&&fs.existsSync(next)&&old.toLowerCase()!==next.toLowerCase())throw Error('A folder already uses that name.')
  if(stem){
    const numbers=new Map(Object.entries(data.chapterNumbers||{}))
    if(number)numbers.set(stem,number);else numbers.delete(stem)
    data.chapterNumbers=Object.fromEntries(numbers)
  }
  if(!data.importName)data.importName=data.title
  data.title=title
  if(move)fs.renameSync(old,next)
  try{
    if(move)fs.writeFileSync(marker,path.basename(next))
    writeJSON(file,data)
  }catch(e){
    if(move){fs.renameSync(next,old);fs.writeFileSync(marker,path.basename(old))}
    throw e
  }
  return {title}
}
if(import.meta.main){
  const request=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''))
  try{
    const reply=request.action?await (await import('./delete.mjs')).deletion(books,request):request.file?await suggest(request.file,request.translate):rename(request)
    console.log(JSON.stringify(reply))
  }catch(e){console.error(e.message);process.exitCode=1}
}

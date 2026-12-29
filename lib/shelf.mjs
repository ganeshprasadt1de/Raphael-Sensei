import fs from 'node:fs'
import path from 'node:path'
import {readJSON,validBook} from './story.mjs'

export function safeName(value){
  const name=Array.from(String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim()).slice(0,80).join('').replace(/[ .]+$/,'')
  return !name||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)?('Series '+name).trim():name
}
function directory(dir){
  if(!fs.existsSync(dir))fs.mkdirSync(dir,{recursive:true})
  if(!fs.lstatSync(dir).isDirectory())throw Error('Choose a local folder: '+dir)
  return dir
}
export function shelf(base){
  const books=path.dirname(base),id=path.basename(base)
  if(!validBook(id)||!fs.lstatSync(base).isDirectory())throw Error('Invalid series folder.')
  const home=path.resolve(books,fs.existsSync(path.join(books,'.parent-manga'))?'../..':'..')
  const root=directory(path.join(home,'Manga')),marker=path.join(base,'shelf.txt')
  if(!fs.existsSync(marker)){
    const title=safeName(readJSON(path.join(base,'series.json')).title||id)
    for(let i=1;;i++){
      const label=i===1?title:title+' ('+i+')'
      const dest=path.join(root,label)
      try{fs.mkdirSync(dest)}catch(e){if(e.code==='EEXIST')continue;throw e}
      try{fs.writeFileSync(marker,label,{flag:'wx'})}
      catch(e){fs.rmdirSync(dest);if(e.code!=='EEXIST')throw e}
      break
    }
  }
  const label=fs.readFileSync(marker,'utf8')
  if(!label||/[<>:"/\\|?*\x00-\x1f]|[ .]$/.test(label))throw Error('Invalid series folder name.')
  const dir=directory(path.join(root,label))
  const input=directory(path.join(dir,'Input')),output=directory(path.join(dir,'Output'))
  const cache=directory(path.join(base,'input'))
  // Preserve extracted archive pages in the reader cache. Move originals only.
  for(const entry of fs.readdirSync(cache,{withFileTypes:true})){
    if(entry.name.startsWith('.'))continue
    const src=path.join(cache,entry.name),dst=path.join(input,entry.name)
    if(entry.isDirectory()&&fs.existsSync(path.join(src,'.complete')))continue
    if(!entry.isDirectory()&&!(entry.isFile()&&/\.(zip|cbz|png|jpe?g|webp)$/i.test(entry.name)))continue
    if(fs.existsSync(dst))throw Error('Both folders contain '+entry.name+'. Rename one copy before importing.')
    fs.renameSync(src,dst)
  }
  return {input,output,cache,base}
}

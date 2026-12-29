import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {readJSON,validBook,suggestions} from './story.mjs'

const join=path.join
const stat=f=>fs.lstatSync(f,{throwIfNoEntry:false})
const names=d=>stat(d)?fs.readdirSync(d):[]
const png=/^(.+)-[a-f0-9]{7}-(fast|quality)\.png$/
const archive=/^(.*)-([a-f0-9]{12})-\d{4}$/
function identity(file){
  const m=file.match(png)
  if(!m)return null
  const a=m[1].match(archive)
  return {folder:a?m[1].slice(0,-5):null,key:a?a[1]:'Loose pages',mode:m[2],label:m[1]}
}
function check(file,dir=false){
  const s=stat(file)
  if(s&&!(dir?s.isDirectory():s.isFile()))throw Error('Deletion blocked. Check the linked or unexpected path '+file)
  return s
}
function leaf(name){
  if(typeof name!=='string'||!name||/[<>:"/\\|?*\x00-\x1f]|[ .]$/.test(name))throw Error('Invalid library name.')
  return name
}
function hash(f,image=false){
  const h=createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024)
  if(image)h.update(fs.statSync(f).size+':')
  const fd=fs.openSync(f,'r')
  try{for(let n;(n=fs.readSync(fd,buf))>0;)h.update(buf.subarray(0,n))}
  finally{fs.closeSync(fd)}
  return h.digest('hex')
}

// Stage in place so a locked file can abort before anything is erased.
function commit(files,changes){
  const moved=[],written=[]
  try{
    for(const f of [...files,...changes.keys()]){
      if(!stat(f))continue
      const tmp=join(path.dirname(f),'.delete-'+randomUUID())
      fs.renameSync(f,tmp)
      moved.push([f,tmp])
    }
    for(const [f,data] of changes){
      fs.writeFileSync(f,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
      written.push(f)
    }
  }catch(e){
    for(const f of written)fs.unlinkSync(f)
    for(const [f,tmp] of moved.reverse())fs.renameSync(tmp,f)
    throw e
  }
  for(const [,tmp] of moved)fs.rmSync(tmp,{recursive:true,maxRetries:3})
}

export async function deletion(books,{id,action,page,confirm}){
  if(typeof id!=='string'||!validBook(id)||!['deleteChapter','deleteSeries'].includes(action))throw Error('Invalid selection.')
  check(books,true)
  const base=join(books,id),series=join(base,'series.json'),marker=join(base,'shelf.txt')
  if(!check(base,true)||!check(series))throw Error('Refresh the library and select the series again.')
  const info=readJSON(series),files=new Set(),changes=new Map(),snapshot=[]
  function remove(f){
    const s=stat(f)
    if(!s)return
    if(!s.isDirectory()&&!s.isFile())throw Error('Linked files cannot be deleted here.')
    files.add(f)
    function inspect(p,t){
      snapshot.push([p,t.ino,t.size,t.mtimeMs])
      if(t.isDirectory())for(const n of names(p)){
        const child=join(p,n),item=stat(child)
        if(!item.isDirectory()&&!item.isFile())throw Error('Remove linked folders from the library first.')
        inspect(child,item)
      }
    }
    inspect(f,s)
  }
  function json(f){check(f);return readJSON(f)}
  let shelf,input,output,description
  if(check(marker)){
    const label=leaf(fs.readFileSync(marker,'utf8'))
    const root=path.resolve(books,stat(join(books,'.parent-manga'))?'../..':'..','Manga')
    check(root,true)
    shelf=join(root,label)
    check(shelf,true)
    for(const other of names(books)){
      if(other.toLowerCase()===id.toLowerCase()||!validBook(other))continue
      const dir=join(books,other),m=join(dir,'shelf.txt')
      if(stat(dir)?.isDirectory()&&check(m)&&fs.readFileSync(m,'utf8').toLowerCase()===label.toLowerCase())
        throw Error('Two series share this folder. Resolve the duplicate before deleting.')
    }
    input=join(shelf,'Input');output=join(shelf,'Output')
    check(input,true);check(output,true)
  }
  if(action==='deleteSeries'){
    if(shelf){remove(input);remove(output)}
    remove(base)
    description='All chapters, imported files, translations, edits and series data will be permanently deleted.'
    if(shelf)description+='\n\nThis includes everything in Input and Output under\n'+shelf
  }else{
    const out=join(base,'output'),edited=join(out,'edited'),cache=join(base,'input'),fixes=join(base,'corrections')
    for(const dir of [out,edited,cache,fixes])check(dir,true)
    const target=identity(leaf(page)),all=names(out).filter(n=>identity(n))
    if(!target||!all.includes(page))throw Error('Refresh the library and select the chapter again.')
    const {folder,key,mode}=target
    const selected=all.filter(n=>identity(n).folder===folder&&identity(n).mode===mode)
    const keep=all.filter(n=>!selected.includes(n))
    const shared=keep.some(n=>identity(n).folder===folder)
    const ids=new Set(),labels=new Set()
    for(const n of selected){
      const stem=n.slice(0,-4),data=json(join(out,stem+'.json'))
      if(data.id)ids.add(data.id)
      labels.add(identity(n).label)
      for(const ext of ['.png','.html','.json']){
        const f=join(out,stem+ext)
        if(check(f))remove(f)
      }
      const edit=join(edited,n)
      if(check(edit))remove(edit)
    }
    const strips=join(base,'strips.json'),index=json(strips)
    for(const [k,v] of Object.entries(index)){
      const [group,,profile]=JSON.parse(k)
      if(group!==folder||profile!==mode)continue
      if(output){
        const f=join(output,leaf(v.name)),s=check(f)
        if(s){
          if(!/\.png$/i.test(v.name)||s.size!==v.stamp?.[0]||s.mtimeMs!==v.stamp[1]||
             Object.values(index).some(x=>x!==v&&x.name.toLowerCase()===v.name.toLowerCase()))
            throw Error('The exported image was changed or is shared. Move it out of Output first.')
          remove(f)
        }
      }
      delete index[k];changes.set(strips,index)
    }
    let count=0
    if(!shared){
      if(folder){
        const dir=join(cache,leaf(folder))
        if(check(dir,true)){
          if(!check(join(dir,'.complete'))||fs.readFileSync(join(dir,'.complete'),'utf8')!==folder.slice(-12))
            throw Error('Cannot verify the extracted chapter.')
          remove(dir)
        }
        if(input)for(const n of names(input)){
          const f=join(input,n)
          if(/\.(zip|cbz)$/i.test(n)&&check(f)&&hash(f).slice(0,12)===folder.slice(-12)){remove(f);count++}
        }
      }else if(input){
        function scan(dir,prefix=''){
          for(const n of names(dir)){
            const f=join(dir,n),s=stat(f)
            if(s.isDirectory())scan(f,prefix+n+'_')
            else if(s.isFile()&&/\.(png|webp|jpe?g)$/i.test(n)&&labels.has((prefix+path.parse(n).name).slice(-82))&&ids.has(hash(f,true))){
              remove(f);count++
            }
          }
        }
        scan(input)
      }
    }
    const clock=join(out,'chapter-times.json'),times=json(clock)
    if(!keep.some(n=>identity(n).key===key&&identity(n).mode===mode)&&check(clock)){
      delete times[key+' ('+mode+')'];changes.set(clock,times)
    }
    if(!keep.some(n=>identity(n).key===key)&&Object.hasOwn(info.chapterNumbers||{},key)){
      delete info.chapterNumbers[key];changes.set(series,info)
    }
    const reading=join(base,'reading.txt')
    if(check(reading)&&selected.includes(fs.readFileSync(reading,'utf8').replace(/^\uFEFF/,'').trim()))remove(reading)
    if(!shared){
      for(const n of keep)ids.delete(json(join(out,n.slice(0,-4)+'.json')).id)
      const history=join(base,'history.json'),record=json(history)
      if(record.pages){
        record.pages=record.pages.filter(p=>!ids.has(p.id))
        if(record.excluded)record.excluded=record.excluded.filter(id=>!ids.has(id))
        changes.set(history,record)
        const context=join(base,'context.json'),terms=join(base,'suggestions.json')
        check(context);check(terms)
        if(record.pages.length){
          const {memory}=await import('./review.mjs'),{characterHistory}=await import('./characters.mjs')
          changes.set(context,{...memory(record.pages),...characterHistory(record.pages)})
          changes.set(terms,suggestions(record.pages,info.glossary||{}))
        }else{remove(context);remove(terms)}
      }
      for(const n of names(fixes)){
        const f=join(fixes,n)
        if(n.endsWith('.corrections.json')&&ids.has(json(f).id))remove(f)
      }
      const cacheDir=join(base,'.cache')
      if(!keep.length&&check(cacheDir,true)){
        const entries=fs.readdirSync(cacheDir)
        const disposable=entries.filter(n=>! /^(?:series-search\.json|universe-search\.json|cover-[a-f0-9]{32}\.jpg)$/.test(n))
        if(disposable.length===entries.length)remove(cacheDir)
        else for(const n of disposable)remove(join(cacheDir,n))
      }
    }
    description=selected.length+' translated page(s), their edits and the chapter export will be permanently deleted.\n\n'+
      (shared?'The other translation mode and its source will stay in the library.':
       count?'Matching imported files will also be deleted ('+count+').':'No matching imported files were found.')
    if(folder)description+='\n\n'+folder
  }
  const token=createHash('sha256').update(JSON.stringify([id,action,page,info.title,snapshot,[...changes]])).digest('hex')
  if(!confirm)return {token,description}
  if(confirm!==token)throw Error('The library changed. Refresh and try again.')
  commit(files,changes)
  if(action==='deleteSeries'&&shelf&&stat(shelf)&&!names(shelf).length)fs.rmdirSync(shelf)
  return {result:'Deleted'}
}

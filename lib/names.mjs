import path from 'node:path'

export function parseName(file){
  const raw=path.basename(file).replace(/\.(zip|cbz|png|jpe?g|webp)$/i,'').normalize('NFKC').replace(/[。．]/g,'.').trim()
  const match=raw.match(/(?:^|[\s_.-])(?:chapter|chap|ch|ep(?:isode)?)[\s_.-]*(\d+(?:[.,_]\d+)*)(?=$|[\s_.-])/i)
    ||raw.match(/第\s*(\d+(?:[.,_]\d+)*)\s*[話章]/)
    ||raw.match(/(?:^|[\s_-]+)(\d+(?:[.,_]\d+)*)$/)
  const number=match?.[1].replace(/[,_]/g,'.')||''
  const prefix=match?raw.slice(0,match.index):raw
  let title=prefix.replace(/(?:^|[ _.-])vol(?:ume)?[ _.-]*\d+[ _.-]*$/i,'').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim()
  if(/^(?:img|dsc|image|page|scan|screenshot|chapter|ch|p)?\s*\d*$/i.test(title))title=''
  if(title===title.toLowerCase())title=title.replace(/(^|\s)[a-z]/g,m=>m.toUpperCase())
  return {title:title.slice(0,120),number}
}

export function comicInfo(zip){
  const entry=zip.getEntries().find(e=>/(^|\/)ComicInfo\.xml$/i.test(e.entryName))
  if(!entry||entry.header.size>262144||entry.header.flags&1)return {}
  const xml=entry.getData().toString('utf8')
  const field=key=>(xml.match(new RegExp('<'+key+'>([^<]{1,250})</'+key+'>','i'))?.[1]||'').trim().normalize('NFKC')
  const title=field('Series').replace(/&amp;/g,'&').replace(/&apos;/g,"'").replace(/&quot;/g,'"').replace(/[\x00-\x1f]/g,' ').slice(0,120)
  const n=field('Number').replace(/[,。]/g,'.')
  return {title,number:/^\d+(?:\.\d+)*$/.test(n)?n:''}
}

export function archiveStem(name,meta){
  const original=path.parse(name).name.normalize('NFKC').replace(/[。．]/g,'.').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
  const parsed=parseName(name)
  const number=meta.number||parsed.number
  if(!number||(!meta.number&&/^(?:\d+)$/.test(number)))return original
  if(parsed.number===number&&original.endsWith(number)&&/(?:chapter|ch)[ ._-]*\d/i.test(original))return original
  const prefix=original.replace(/(?:[ _.-]*(?:chapter|chap|ch|ep(?:isode)?)?[ _.-]*\d+(?:[.,_]\d+)*|第\s*\d+(?:[.,_]\d+)*\s*[話章])$/i,'')
  return (prefix.trim()?prefix.trim()+'-':'')+'chapter-'+number
}

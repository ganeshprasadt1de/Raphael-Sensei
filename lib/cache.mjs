import {installed} from './genre.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {deflateRawSync,inflateRawSync} from 'node:zlib'
const root=path.resolve(import.meta.dirname,'..')
export const digest=value=>createHash('sha256').update(value).digest('hex')
const sources={track:['magi.mjs','graph.mjs','magi-assets.json'],ocr:['headings.mjs','lexicon.mjs','surnames.mjs','surnames.json','vision.mjs','incremental.mjs','regions.mjs','margins.mjs','reread.mjs','recover-text.mjs','roman.mjs'],translation:['dictionary.mjs','genre.mjs','novel-terms.json','expressions.json','lexicon.mjs','surnames.mjs','surnames.json','draft.mjs','roman.mjs','adjectives.json','translator.mjs','review.mjs'],visual:['dictionary.mjs','genre.mjs','novel-terms.json','expressions.json','lexicon.mjs','surnames.mjs','surnames.json','review.mjs','session.mjs','focus.mjs','accelerator.mjs'],repair:['cleanup.mjs','incremental.mjs']}
const dictionaryHash=String(installed)+['jmdict.bin','noun-readings.bin'].map(name=>digest(fs.readFileSync(path.join(import.meta.dirname,name)))).join('')
const versions=Object.fromEntries(Object.entries(sources).map(([k,files])=>[k,digest((files.includes('dictionary.mjs')?dictionaryHash:'')+files.map(f=>fs.readFileSync(path.join(import.meta.dirname,f),'utf8')).join('\n'))]))
const files=new Map()
function stamp(name){
 const file=path.resolve(root,name)
 if(!files.has(file)){
   const s=fs.statSync(file);files.set(file,[name,s.size,s.mtimeMs])
 }
 return files.get(file)
}
export function cache(folder,type,key,assets=[]){
 const dir=path.join(folder,'.cache',type)
 const file=path.join(dir,digest(JSON.stringify([versions[type],key,assets.map(stamp)])))
 return {
  get(){
    if(!fs.existsSync(file))return
    try{
      const data=fs.readFileSync(file)
      const json=inflateRawSync(data.subarray(64),{maxOutputLength:32*1024*1024})
      if(digest(json)===data.subarray(0,64).toString())return JSON.parse(json)
    }catch{}
    console.warn('Invalid cache entry. Recomputing',type)
  },
  put(v){
   fs.mkdirSync(dir,{recursive:true})
   const json=JSON.stringify(v)
   const part=file+'.'+process.pid
   fs.writeFileSync(part,Buffer.concat([Buffer.from(digest(json)),deflateRawSync(json,{level:1})]))
   fs.renameSync(part,file)
  }
 }
}

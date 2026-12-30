import {genre} from './genre.mjs'
import expressions from './expressions.json' with {type:'json'}
import fs from 'node:fs'
import {inflateRawSync} from 'node:zlib'
const buckets=new Map()
let bytes
function lookup(word){
 if(!word)return
 const i=word.charCodeAt(0)&255
 if(!buckets.has(i)){
   bytes??=fs.readFileSync(new URL('./jmdict.bin',import.meta.url))
   const data=bytes.subarray(bytes.readUInt32LE(i*4),bytes.readUInt32LE(i*4+4))
   if(buckets.size>=64)buckets.delete(buckets.keys().next().value)
   buckets.set(i,JSON.parse(inflateRawSync(data)))
 }
 const page=buckets.get(i)
 return Object.hasOwn(page,word)?page[word]:undefined
}
// Keep the printed term intact. A two character title may use a figurative
// modifier. Offer component senses only when the dictionary confirms its head.
export function senses(word){
 if(genre.has(word))return genre.get(word).en
 const entry=lookup(word)
 if(!entry&&word.length>=4&&/^[一-龯]+$/.test(word)){
   const pairs=[]
   for(let i=2;i<=word.length-2;i++){
     const a=lookup(word.slice(0,i)),b=lookup(word.slice(i))
     if(a&&b)pairs.push(a[1]+' '+b[1])
   }
   return pairs.length===1?pairs[0]:''
 }
 if(!entry)return ''
 const meanings=entry.slice(1)
 if(entry[0]<4&&/^[一-龯]{2}$/.test(word)){
   const head=lookup(word[1])?.slice(1).find(h=>meanings.some(m=>m.endsWith(' '+h)))
   const mod=lookup(word[0])?.slice(1).filter(t=>/^[a-z]{3,14}$/.test(t))
   if(head&&mod?.length)return [mod[0],head].map(s=>s[0].toUpperCase()+s.slice(1)).join(' ')
 }
 // Alternatives can get copied verbatim into a short ability label.
 // Keep ambiguous general nouns open for the model.
 return entry[0]>=4||meanings.length===1?meanings[0]:''
}
// A voicing mark can change an entire loanword. Offer an adjacent
// specialist reading only when it also matches the printed ability.
// Keep the original OCR in the model input.
function relatedReading(line,title,keys){
 const stems=title.toLowerCase().split(/[^a-z]+/).map(s=>s.replace(/ing$/,''))
 const options=new Map()
 for(const [text] of line.matchAll(/[ァ-ヺー]{3,}/gu)){
   if(genre.has(text)||keys.some(k=>k&&(k.includes(text)||text.includes(k))))continue
   const plain=text.normalize('NFD').replace(/[\u3099\u309a]/g,'').normalize('NFC')
   if(plain===text||keys.some(k=>k&&(k.includes(plain)||plain.includes(k)))||[...plain].filter((c,i)=>c!==text[i]).length!==1)continue
   const en=genre.get(plain)?.en
   if(en&&stems.includes(en.toLowerCase())&&en.length>=4)options.set(text,plain+' ('+en+')')
 }
 return options.size===1?[...options][0]:null
}
export function hints(texts,glossary={}){
 const result=new Map(),keys=Object.keys(glossary)
 // Require several genre cues or a typographically marked term before
 // applying specialist readings. Ordinary conversations stay unmarked.
 const roles=new Set()
 for(const text of texts){
   for(const [chunk] of text.matchAll(/[一-龯々ァ-ヺー]{2,}/gu)){
     if(genre.get(chunk)?.role)roles.add(chunk)
   }
 }
 for(const line of texts){
   const quoted=line.matchAll(/(?:[「『【“〝”"\[]|(?<=の)(?![一-龯々ァ-ヺー]+”[一-龯々ァ-ヺー]+”))([一-龯々ァ-ヺー]{2,12})[」』】”〟"\]]/gu)
   for(const [,key] of quoted){
     if(keys.some(k=>k&&(k.includes(key)||key.includes(k))))continue
     const value=senses(key)
     if(value){
       result.set(key,value)
       if(result.size<4&&/[ァ-ヺ]/.test(line)){
         const cue=relatedReading(line.split(/[。！？!?]/).find(s=>s.includes(key))||'',value,keys)
         if(cue)result.set(...cue)
       }
     }
     if(result.size>=4)break
   }
   if(roles.size>=2||/[【〝]/.test(line)){
     for(const [key] of line.matchAll(/[一-龯々ァ-ヺー]{2,}/gu)){
       if(result.size>=4)break
       if(genre.get(key)?.role&&!keys.some(k=>k&&(key.includes(k)||k.includes(key))))result.set(key,genre.get(key).en)
     }
   }
   for(let i=0;i<line.length-2&&result.size<4;i++){
     const possible=expressions[line.slice(i,i+3)]
     if(!possible)continue
     const hits=possible.filter(([stem,term])=>line.startsWith(stem,i)&&(stem===term||/^[ぁ-ん]/.test(line.slice(i+stem.length)))).sort((a,b)=>b[0].length-a[0].length)
     if(!hits.length||hits[1]?.[0].length===hits[0][0].length)continue
     const [stem,key]=hits[0]
     if(keys.some(k=>k&&(k.includes(stem)||key.includes(k))))continue
     const value=lookup(key)?.[1]
     if(value)result.set(key,value)
     i+=stem.length-1
   }
   if(result.size>=4)break
 }
 return [...result].map(([k,v])=>k+'≈'+v).join('; ')
}

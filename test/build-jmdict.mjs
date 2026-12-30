// Build the offline index from the English JMdict Simplified JSON.
// See ../lib/jmdict-license.txt for provenance and redistribution terms.
import fs from 'node:fs'
import {deflateRawSync} from 'node:zlib'
const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
// Count independent entries that use each English reading of a kanji
// as the first part of a compound. Avoid counting repeated glosses.
// Count how consistently a word occurs in the same specialist field.
const frequency=new Map()
for(const w of data.words)for(const sense of w.sense){
 const words=new Set(sense.gloss.flatMap(g=>g.text.toLowerCase().match(/[a-z]{3,}/g)||[]))
 for(const word of words){
   if(!frequency.has(word))frequency.set(word,new Map())
   const count=frequency.get(word)
   for(const field of ['*',...sense.field])count.set(field,(count.get(field)||0)+1)
 }
}
function specialist(gloss,field){
 if(gloss.length<2||!gloss.every(g=>/^[a-z]{3,}$/.test(g)))return
 const values=gloss.map(g=>{
   const counts=frequency.get(g)
   const hits=counts.get(field)||0
   return {g,hits,score:hits/counts.get('*')}
 }).sort((a,b)=>b.score-a.score)
 const [first,second]=values
 if(first.hits>=3&&first.score>2*second.score)return first.g
}
const support=new Map()
for(const w of data.words){
 const initials=new Set(w.kanji.filter(k=>/^[一-龯]{2,}$/.test(k.text)).map(k=>k.text[0]))
 if(!initials.size)continue
 const tokens=new Set(w.sense.flatMap(s=>s.gloss.flatMap(g=>g.text.toLowerCase().match(/[a-z]{3,}/g)||[])))
 for(const c of initials){
   if(!support.has(c))support.set(c,new Map())
   const counts=support.get(c)
   for(const t of tokens)counts.set(t,(counts.get(t)||0)+1)
 }
}
// Compare general noun glosses against independent compounds.
 // Build the evidence once, rather than evaluating candidates per page.
 const nouns=new Map()
 for(const w of data.words){
   if(w.sense.length!==1||w.sense[0].field.length||w.sense[0].gloss.length<2||!w.sense[0].partOfSpeech.includes('n'))continue
   for(const k of w.kanji)if(/^[一-龯]{2}$/.test(k.text))nouns.set(k.text,new Map())
 }
 for(const w of data.words){
   const terms=new Set()
   for(const {text} of w.kanji){
     if(text.length<3)continue
     for(let i=0;i<text.length-1;i++){
       const key=text.slice(i,i+2)
       if(nouns.has(key))terms.add(key)
     }
   }
   if(!terms.size)continue
   const words=new Set(w.sense.flatMap(s=>s.gloss.flatMap(g=>g.text.toLowerCase().match(/[a-z]{3,}/g)||[])))
   for(const term of terms){
     const counts=nouns.get(term)
     for(const word of words)counts.set(word,(counts.get(word)||0)+1)
   }
 }
const phrases=new Map()
const buckets=Array.from({length:256},()=>new Map())
for(const w of data.words){
 const senses=w.sense.filter(s=>!s.misc.some(x=>['arch','obs','rare','obsc'].includes(x)))
 const domain=s=>s.field.some(x=>['vidg','manga','anime'].includes(x))||s.gloss.some(g=>/\b(?:fiction|video games|role-playing games)\b/i.test(g.text))
 for(const k of [...w.kanji,...(!w.kanji.length?w.kana:[])]){
   if(!/^[一-龯々ぁ-んァ-ヺー]{1,18}$/u.test(k.text))continue
   const entries=senses.filter(s=>s.appliesToKanji.includes('*')||s.appliesToKanji.includes(k.text))
   const special=entries.find(domain)
   const idioms=entries.filter(s=>s.misc.includes('id')||s.misc.includes('yoji')||s.partOfSpeech.includes('exp')&&/[一-龯][ぁ-ん]*[をにが][一-龯]/.test(k.text))
   // A field label restricts the sense. Prefer general usage when
   // no relevant specialist field matches. Do not prescribe one reading
   // for expressions that also have a literal or distinct idiomatic use.
   const idiom=idioms.length===1&&entries.length===1?idioms[0]:null
   const sense=special||idiom||entries.find(s=>!s.field.length)||entries[0]
   if(!sense)continue
   const gloss=sense.gloss.map(g=>g.text.replace(/\((someone|something|somebody)\)/gi,'$1').replace(/\s*\(.*?\)/g,'').trim()).filter(t=>t&&t.length<=48&&!/[|<>{}]/.test(t)).slice(0,6)
   if(!gloss.length)continue
   // Alternate regional spellings of a single gloss add no information.
   const unique=new Set()
   for(let i=0;i<gloss.length;){
     const key=gloss[i].toLowerCase().replace(/e(?=ment$)/,'').replace(/our/g,'or')
     if(unique.has(key))gloss.splice(i,1)
     else{unique.add(key);i++}
   }
   if(nouns.has(k.text)&&entries.length===1&&!sense.field.length){
     const evidence=nouns.get(k.text)
     const score=s=>Math.min(...s.toLowerCase().split(/\s+/).map(t=>evidence.get(t)||0))
     const ranked=gloss.slice().sort((a,b)=>score(b)-score(a))
     if(score(ranked[0])>=Math.max(3,3*(score(ranked[1]||'')||0)))gloss.splice(0,gloss.length,ranked[0])
   }
   if(entries.length===1&&sense.field.length===1&&sense.partOfSpeech.includes('n')){
     const preferred=specialist(gloss,sense.field[0])
     if(preferred)gloss.splice(0,gloss.length,preferred)
   }
   gloss.splice(3)
   if((special||idiom)&&k.text.length>=4&&/[一-龯]/.test(k.text)){
     const verb=sense.partOfSpeech.some(p=>/^v[15]/.test(p))
     const prefix=verb?k.text.slice(0,-1):k.text
     if(prefix.length>=3){
       const key=prefix.slice(0,3)
       if(!phrases.has(key))phrases.set(key,[])
       if(!phrases.get(key).some(([,term])=>term===k.text))phrases.get(key).push([prefix,k.text])
     }
   }
   if(k.text.length===1&&support.has(k.text)){
     const counts=support.get(k.text)
     gloss.sort((a,b)=>(counts.get(b)||0)-(counts.get(a)||0))
   }
   const disambiguated=sense!==entries[0]&&!sense.field.length&&entries[0].field.length>0
   const rank=(special?12:idiom?8:disambiguated?4:0)+(k.common?2:0)+(w.kanji[0]===k?1:0)
   const bucket=buckets[k.text.charCodeAt(0)&255]
   if((bucket.get(k.text)?.[0]??-1)<rank)bucket.set(k.text,[rank,...gloss])
 }
}
const chunks=buckets.map(b=>deflateRawSync(Buffer.from(JSON.stringify(Object.fromEntries(b))),{level:9}))
const offsets=Buffer.alloc(257*4)
let pos=offsets.length
for(const [i,b] of chunks.entries()){offsets.writeUInt32LE(pos,i*4);pos+=b.length}
offsets.writeUInt32LE(pos,256*4)
fs.writeFileSync(new URL('../lib/jmdict.bin',import.meta.url),Buffer.concat([offsets,...chunks]))
fs.writeFileSync(new URL('../lib/expressions.json',import.meta.url),JSON.stringify(Object.fromEntries(phrases)))
console.log(data.dictDate,buckets.reduce((n,b)=>n+b.size,0),pos)

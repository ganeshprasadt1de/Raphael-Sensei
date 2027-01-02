import {genre} from './genre.mjs'
import expressions from './expressions.json' with {type:'json'}
import fs from 'node:fs'
import {inflateRawSync} from 'node:zlib'
const buckets=new Map()
const readings=new Map()
let nouns
function pronunciations(word){
 if(!word.length||word.length>6)return []
 const i=word.charCodeAt(0)&255
 if(!readings.has(i)){
   nouns??=fs.readFileSync(new URL('./noun-readings.bin',import.meta.url))
   const page=nouns.subarray(nouns.readUInt32LE(4*i),nouns.readUInt32LE(4*i+4))
   if(readings.size>=32)readings.delete(readings.keys().next().value)
   readings.set(i,JSON.parse(inflateRawSync(page)))
 }
 return readings.get(i)[word]||[]
}
// A puzzled listener can repeat a printed term using only its sounds.
// Match the entire pronunciation, including long vowels, before using
// the previous bubble's spelling as input. Preserve the printed OCR.
function matchesReading(word,token,depth=0){
 if(pronunciations(word).includes(token))return true
 if(depth>=2)return false
 for(let i=2;i<word.length&&i<=6;i++){
   for(const prefix of pronunciations(word.slice(0,i))){
     if(token.startsWith(prefix)&&matchesReading(word.slice(i),token.slice(prefix.length),depth+1))return true
   }
 }
 return false
}
export function phoneticReply(previous,b,glossary){
 const token=b.jp?.match(/^[.…]*([ァ-ヶー]{4,})[?？]+$/u)?.[1]
 if(!token||!previous||[previous,b].some(r=>!r.jp||r.extra||r.truncated||r.literal||r.corrected||
    r.approved||r.sourceEdited||r.catalogHeading||!(r.ocrScore>=.9)))return
 if(Object.keys(glossary).some(k=>k&&token.includes(k)))return
 const matches=new Set()
 for(const [word] of previous.jp.matchAll(/[一-龯]{2,}/gu)){
   if(matchesReading(word,token))matches.add(word)
 }
 if(matches.size===1)return b.jp.replace(token,[...matches][0])
}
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
// Require two entries, one for the stem and one including the kana ending.
export function supportedCompound(original,term,right){
 const suffix=right.match(/^[ぁ-ん]{1,4}/u)?.[0]
 if(!suffix||!lookup(term)||lookup(original))return false
 let known=false
 for(let i=1;i<=suffix.length;i++){
   const end=suffix.slice(0,i)
   if(lookup(original+end))return false
   if(lookup(term+end)?.[0]===3)known=true
 }
 return known
}

// A short question about a scene can look like a call to a person.
// Only supply a single common sense if the reply points to a place.
export function sceneQuestion(items,glossary={}){
 const [question,reply]=items
 const word=question?.jp?.match(/^[ー―….]+([一-龯])[?？]$/u)?.[1]
 if(!word||!reply||!(question.ocrScore>=.62)||question.ocrAlternatives?.length||
    question.extra||question.corrected||question.approved||question.sourceEdited||question.truncated||question.catalogHeading||
    Object.keys(glossary).some(k=>k.includes(word))||items.some(b=>b.speaker===word))return
 const location=b=>b?.ocrScore>=.95&&!b.extra&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.truncated&&!b.catalogHeading&&
   b.jp.match(/(ここ|あそこ|そこ)(?:に|で|は|が|へ)/u)?.[1]
 const place=location(reply)
 if(!place||question.ocrScore<.95&&location(items[2])!==place)return
 const entry=lookup(word)
 if(entry?.length===2&&entry[0]===3)return word+' = '+entry[1]
}
// Find a unique nearby noun whose dictionary sense is the class
// counted by this suffix. Never infer a species from the suffix alone.
export function counterReferent(counter,context){
 const senses=lookup(counter)?.slice(1)
 if(senses?.length!==1)return
 const category=senses[0].match(/^counter for (?:\w+ )*(\w+)s$/)?.[1]
 if(!category||!['animal','bird','person','human','fish','insect'].includes(category))return
 const nouns=new Set()
 for(const b of context){
   if(!(b.ocrScore>=.9)||b.truncated||b.disputedNumbers||b.extra)continue
   for(const match of (b.jp||'').matchAll(/[一-龯]{2,6}/gu)){
     let word=match[0]
     // OCR dialogue often omits を before an inflected verb.
     if(word.length>2&&!pronunciations(word).length&&/^[たてるなま]/u.test(b.jp.slice(match.index+word.length))&&
        lookup(word.at(-1)+'る')?.slice(1).some(s=>s.startsWith('to ')))word=word.slice(0,-1)
     if(lookup(word)?.slice(1).includes(category))nouns.add(word)
   }
 }
 if(nouns.size===1)return [...nouns][0]
}
// In colloquial dialogue a counted object and a verb can form one
// unbroken string of kanji. Require an attested counter and a unique
// noun boundary before supplying the missing possessive particle.
export function countedObject(jp){
 const m=jp.match(/^([一-龯ァ-ヶー]+は[一二三四五六七八九十0-9０-９]+[一-龯]につき[一二三四五六七八九十0-9０-９]+([一-龯]))([一-龯]{3,7})(?=[ぁ-ん])/u)
 if(!m||!lookup(m[2])?.slice(1).some(s=>s.startsWith('counter for ')))return jp
 const run=m[3],noun=run.slice(0,-1)
 const verb=jp.slice(m[1].length+noun.length).match(/^[一-龯][ぁ-ん]{1,6}/u)?.[0]
 if(!verb||!lookup(verb)?.slice(1).some(s=>s.startsWith('to ')))return jp
 if(!pronunciations(noun).length||pronunciations(m[2]+noun).length)return jp
 for(let i=2;i<noun.length;i++)if(pronunciations(run.slice(0,i)).length)return jp
 return m[1]+'の'+jp.slice(m[1].length)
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
   // Consult complete dictionary entries before splitting a compound
   // at の or interpreting a title with its honorific still attached.
   for(const hit of line.matchAll(/(?:^|[をはがにと、。!！?？.…])([一-龯]{1,3}の[一-龯]{1,4}[ぁ-ん]?)(?=なんて|など|[をはがにで])/gu)){
     const key=hit[1]
     if(result.size>=4||keys.some(k=>k&&(k.includes(key)||key.includes(k))))continue
     const entry=lookup(key)
     if(entry&&entry[0]<=1)result.set(key,entry[1])
   }
   const title=line.match(/(?:ますか|ですか|ください|下さい)[、…]*御([一-龯]{2,4})[。！？!?]*$/u)?.[1]
   if(title&&result.size<4&&!keys.some(k=>k&&line.includes(k))){
     const entry=lookup(title)
     if(entry?.length===2&&entry[0]<=1)result.set('御'+title,entry[1])
   }
   // A short question may be the only occurrence of a noun. When all
   // senses agree on a modifier, preserve the alternatives for context.
   const noun=line.match(/^([一-龯]{2,4})か[!！?？]*[?？][!！?？]*$/u)?.[1]
   if(noun&&result.size<4&&!keys.some(k=>k&&(k.includes(noun)||noun.includes(k)))){
     const meanings=lookup(noun)?.slice(1)
     if(meanings?.length>=2&&meanings.every(s=>/^[a-z]{3,} [a-z]+$/.test(s))&&
        new Set(meanings.map(s=>s.split(' ')[0])).size===1)result.set(noun,meanings.join(' / '))
   }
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
 // Short katakana compounds often get transliterated. Offer a single
 // dictionary sense only for a complete noun followed by a particle.
 for(const line of texts){
   if(result.size>=4)break
   for(const [key] of line.matchAll(/(?<![ァ-ヺー・])[ァ-ヺー]{3,4}(?=[はがをのにでと])/gu)){
     if(result.size>=4)break
     if(result.has(key)||keys.some(k=>k&&(k.includes(key)||key.includes(k))))continue
     const entry=lookup(key)
     if(entry?.length===2&&/^[a-z]+ [a-z]+$/.test(entry[1]))result.set(key,entry[1])
   }
 }
 return [...result].map(([k,v])=>k+'≈'+v).join('; ')
}

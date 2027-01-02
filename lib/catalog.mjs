import {Worker,workerData,parentPort,isMainThread} from 'node:worker_threads'
import fs from 'node:fs'
import path from 'node:path'

// Only transport failures expire. A completed search includes a confirmed miss.
const lifetime=data=>data.failed?60000:Infinity
const key=s=>typeof s==='string'?s.normalize('NFKC').toLowerCase().replace(/\bwo\b/g,'o').replace(/[\s,.'’・:‐-―-]/gu,''):''
const name=s=>typeof s==='string'&&/^[A-Z][\p{Script=Latin}'’.-]*(?: [A-Z][\p{Script=Latin}'’.-]*){0,4}$/u.test(s)&&s.length<=64
const kana=s=>typeof s==='string'&&/^[ァ-ヺー]{3,}(?:・[ァ-ヺー]{2,})*$/.test(s)&&s.length<=50
const title=s=>typeof s==='string'&&s.length<=140&&/^[\p{L}\p{M}\p{N} \[\]【】.,:!?'"‘’“”()〜~&+・ー-]+$/u.test(s)&&key(s).length>=3
// Compare long mixed translations only when the original and an English
// alias together account for every token. Never rank by prefix alone.
const words=s=>s.toLowerCase().replace(/\bwo\b/g,'o').split(/[\s,.:~-]+/).filter(Boolean)
const romanTitle=s=>s.normalize('NFKC').replace(/[:~]/g,' ').replace(/\s+/g,' ').trim()
function mixed(query,m){
 query=romanTitle(query)
 const t=m.title
 if(!t?.romaji||!t.native||!/^[a-z ,.-]+$/i.test(query))return false
 const a=words(query),b=words(t.romaji)
 if(a.length<10||b.length<9)return false
 // 人 may be read as jin in compounds or hito on its own.
 if(t.native.includes('人')){
   for(const parts of [a,b])for(let i=1;i<parts.length;i++){
     if(parts[i]==='hito')parts.splice(i-1,2,parts[i-1]+'jin')
   }
 }
 let left=0,right=0
 while(left<a.length&&a[left]===b[left])left++
 while(right<Math.min(a.length,b.length)-left&&a.at(-1-right)===b.at(-1-right))right++
 if(left<3||right<4||left+right<9||left+right!==b.length-1)return false
 const phrase=a.slice(left,a.length-right)
 if(phrase.length<2||phrase.length>3||phrase.some(x=>x.length<3))return false
 const aliases=[t.english,...(Array.isArray(m.synonyms)?m.synonyms:[])]
 return aliases.some(x=>typeof x==='string'&&(' '+words(x).join(' ')+' ').includes(' '+phrase.join(' ')+' '))
}
// A reader slug can omit a terminal punctuation mark. Require the entire
// long title, and never discard punctuation supplied by the reader.
const slugTitle=q=>key(q).length>=18&&/^[a-z0-9 -]+$/i.test(q)
function matchesTitle(q){
 const k=key(q),slug=slugTitle(q)
 return t=>{
   const candidate=key(t)
   return candidate===k||slug&&(candidate===k+'!'||candidate===k+'?')
 }
}
export function matchSeries(query,media){
 if(typeof query!=='string'||!title(query.normalize('NFKC'))||!Array.isArray(media))return null
 const queryKey=key(query)
 const matches=matchesTitle(query)
 const exact=media.filter(m=>Number.isSafeInteger(m?.id)&&m.id>0&&[m.title?.romaji,m.title?.native,m.title?.english,...(Array.isArray(m.synonyms)?m.synonyms:[])].some(matches))
 // A ZIP may omit a subtitle. Only accept a long, unique main title.
 if(!exact.length&&queryKey.length>=18&&media.length===1){
   const only=media[0]
   if(Number.isSafeInteger(only?.id)&&only.id>0&&[only.title?.romaji,only.title?.english,only.title?.native]
      .some(t=>typeof t==='string'&&key(t.split(/:\s+|：|～/)[0])===queryKey))exact.push(only)
 }
 if(!exact.length)for(const m of media)if(Number.isSafeInteger(m?.id)&&m.id>0&&mixed(query,m))exact.push(m)
 if(exact.length!==1)return null
 const {id,title:t,characters}=exact[0]
 const entries=new Map()
 function add(jp,en){
   if(!kana(jp)||!name(en))return
   entries.set(jp,entries.has(jp)?null:en)
 }
 for(const node of characters?.nodes||[]){
   const n=node?.name
   if(!n?.native||typeof n.native!=='string')continue
   const native=n.native.normalize('NFKC').replaceAll('=','・')
   add(native,n.full)
   const parts=native.split('・')
   if(kana(native)&&parts.length===2&&n.first&&n.last&&n.full===n.first+' '+n.last)add(parts[0],n.first)
 }
 const names=Object.fromEntries([...entries].filter(([,en])=>en))
 const label=title(t.native)&&/[ぁ-龯]/.test(t.native)&&title(t.english)&&/^[A-Za-z0-9]/.test(t.english)?[t.native,t.english]:null
 const credits={}
 for(const edge of exact[0].staff?.edges||[]){
   const n=edge?.node?.name
   if(!['Story','Original Story','Story & Art','Character Design','Art'].includes(edge?.role)||!name(n?.full)||typeof n?.native!=='string')continue
   const jp=n.native.normalize('NFKC').replaceAll(' ','')
   if(/^[ぁ-龯ー]{2,18}$/.test(jp))credits[edge.role]=Object.hasOwn(credits,edge.role)?null:[jp,n.full]
 }
 const native=typeof t.native==='string'?t.native.split(/[～〜:：]/)[0].trim():''
 return {id,names,label,credits,...(!label&&title(native)&&/[一-龯]{6,}/.test(native)&&{native}),cover:exact[0].coverImage?.large||null}
}

const fields=`fragment Details on Media {id synonyms coverImage{large} title{romaji native english} staff(perPage:8,sort:RELEVANCE){edges{role node{name{full native}}}} characters(perPage:50,sort:[ROLE,RELEVANCE]){nodes{id name{full first last native}}}}`
// Search a stable prefix alongside the full title. A prefix can find a
// differently spaced title, but only a complete normalized alias can win.
function prefixFor(q){
 const words=romanTitle(q).split(' ')
 if(words.length>=4&&words.slice(0,2).every(w=>/^[a-z]{3,}$/i.test(w))&&words.slice(0,2).join('').length>=10)return words.slice(0,2).join(' ')
}
async function lookup(q){
 const normalized=romanTitle(q),tokens=normalized.split(' ')
 const long=tokens.length>=10&&/^[a-z ,.-]+$/i.test(normalized)&&tokens.slice(-5).join(' ').length>=18
 const variables=long?{q,tail:tokens.slice(-5).join(' ')}:{q}
 const prefix=prefixFor(q)
 if(prefix)variables.prefix=prefix
 const page='Page(perPage:3){media(search:$q,type:MANGA,format:MANGA){...Details}}'
 const search='query($q:String!'+(long?', $tail:String!':'')+(prefix?', $prefix:String!':'')+'){'+page+(long?' ending:'+page.replace('$q','$tail'):'')+(prefix?' beginning:'+page.replace('$q','$prefix'):'')+'} '+fields
 const res=await fetch('https://graphql.anilist.co',{method:'POST',redirect:'error',
   headers:{'Content-Type':'application/json','Accept':'application/json'},
   body:JSON.stringify({query:search,variables}),signal:AbortSignal.timeout(3500)})
 if(!res.ok)throw Error('catalog unavailable')
 const json=await res.json()
 if(json.errors||!Array.isArray(json.data?.Page?.media))throw Error('invalid response')
 const media=json.data.Page.media
 const candidates=new Map([...media,...(json.data.ending?.media||[])].map(m=>[m.id,m]))
 const matches=matchesTitle(q)
 for(const m of json.data.beginning?.media||[]){
   if([m.title?.romaji,m.title?.native,m.title?.english,...(m.synonyms||[])].some(matches))candidates.set(m.id,m)
 }
 return matchSeries(q,[...candidates.values()])
}
if(!isMainThread&&workerData?.task==='series-search'){
 try{parentPort.postMessage({match:await lookup(workerData.title)})}
 catch{parentPort.postMessage({failed:true})}
}

export function startSearch(folder,q,enabled,background=false,refresh=false){
 const state={status:'off'}
 if(enabled!==true||typeof q!=='string'||!title(q.normalize('NFKC')))return state
 // Refresh old misses only when the search changed.
 const version=slugTitle(q)?8:prefixFor(q)?7:romanTitle(q)===q?5:6
 const file=path.join(folder,'.cache','series-search.json')
 const series=path.join(folder,'series.json')
 const tracked=fs.existsSync(series)
 if(fs.lstatSync(path.dirname(file),{throwIfNoEntry:false})?.isSymbolicLink())return state
 let previous
 const label='Series search'
 try{
   const data=JSON.parse(fs.readFileSync(file,'utf8'))
   if(data.title===q&&[3,4,5,6,7,version].includes(data.version)&&Number.isSafeInteger(data.match?.id))previous=data.match
   if(!refresh&&(data.failed===true||data.match===null||data.match)&&(data.version===version||previous)&&data.title===q&&data.time<=Date.now()&&Number.isFinite(data.time)&&Date.now()-data.time<lifetime(data)&&(!data.match||(Number.isSafeInteger(data.match.id)))){
     return {expires:data.time+lifetime(data),status:data.failed?'unavailable':data.match?'cached':'unmatched',match:data.match}
   }
 }catch{}
 state.status='pending'
 let worker
 try{worker=new Worker(new URL(import.meta.url),{execArgv:[],workerData:{task:'series-search',title:q}})}
 catch{state.status='unavailable';state.expires=Date.now()+60000;return state}
 let complete
 if(background)state.ready=new Promise(resolve=>{complete=resolve})
 const done=result=>{
   if(state.status!=='pending')return
   state.status=result.failed?'unavailable':result.match?'matched':'unmatched'
   state.expires=Date.now()+lifetime(result)
   state.match=result.match
   if(previous&&!result.failed&&!result.match)state.status='retained'
   const temp=file+'.'+process.pid+'.'+crypto.randomUUID()+'.tmp'
   try{
     if(tracked&&JSON.parse(fs.readFileSync(series,'utf8').replace(/^\uFEFF/,'')).title!==q)throw Error('Series changed')
     if(refresh&&(result.failed||state.status==='retained'))return
     if(!fs.existsSync(path.dirname(file)))fs.mkdirSync(path.dirname(file))
     fs.writeFileSync(temp,JSON.stringify({version,title:q,time:Date.now(),...result}))
     fs.renameSync(temp,file)
   }catch{state.saved=false;console.warn('Could not save the series search cache.')}
   finally{
     if(fs.existsSync(temp))try{fs.unlinkSync(temp)}catch{}
     if(complete)complete()
   }
   if(!complete)console.log(label+': '+state.status+'.')
 }
 worker.once('message',done)
 worker.once('error',()=>done({failed:true}))
 worker.once('exit',()=>done({failed:true}))
 if(!background)worker.unref()
 return state
}

// Suppress the binding only for explicit contradictory cover evidence.
export function conflictingCover(match,blocks,height){
 const jp=match?.label?.[0],credits=match?.credits
 if(!jp||!credits?.['Original Story']||!(credits.Art||credits['Story & Art']))return false
 const lines=blocks.filter(b=>!b.extra&&b.jp&&b.ocrScore>=.75)
 const text=lines.map(b=>b.jp.normalize('NFKC').replace(/\s/g,'')).join('\n')
 if(Object.values(credits).some(c=>c?.[0]&&text.includes(c[0])))return false
 const author=lines.find(b=>b.ocrScore>=.8&&/^原作[：:\s]*[ぁ-龯ー]{2,18}[、・\s]+(?:漫画|作画)/u.test(b.jp))
 if(!author||!lines.some(b=>b.y<height*.25&&/[ぁ-龯ー]{10}/.test(b.jp)&&/[一-龯]/.test(b.jp)))return false
 for(let i=0;i<jp.length-3;i++)if(text.includes(jp.slice(i,i+4)))return false
 return true
}

function titledVariant(word,target,jp,raw,en){
 if(!/^[ラリルレロ]/.test(jp))return false
 const call=raw.startsWith(jp)&&/^[!?！？、]/.test(raw.slice(jp.length))&&en.startsWith(word)&&/^[!?,]/.test(en.slice(word.length))
 if(!call&&!raw.match(new RegExp(jp+'(?:様|さん|君|くん|殿|先生)')))return false
 if(!call&&!new RegExp('(?:^|\\s|[.,!?…])(?:Mr\\.|Ms\\.|Sir|Lord|Lady|Master|Miss)\\s+'+word+'\\b').test(en))return false
 const sound=s=>s.toLowerCase().replace(/^r/,'l').replace(/gh$/,'g').replace(/([bcdfghjklmnprstvz])\1/g,'$1')
 return word!==target&&sound(word).length>=3&&sound(target)===sound(word)
}

// Apply evidence after generation. Prompt changes can alter unrelated translations.
function variant(word,target,jp){
 if(word===target)return true
 if(word.length>=4&&target===word+'e'&&/[トドクグプブ]$/.test(jp))return true
 // Different romanization conventions can spell the same leading kana.
 const pair=({シ:['Shi','Si'],チ:['Chi','Ti'],ツ:['Tsu','Tu']})[jp?.[0]]
 if(pair&&word.length>=4&&target.startsWith(pair[0])&&word===pair[1]+target.slice(pair[0].length))return true
 // Japanese ラ行 can be rendered with either initial in English.
 if(target.length>=5&&/^[LR]/.test(target)&&/^[LR]/.test(word)&&word.slice(1)===target.slice(1))return true
 if(Math.min(word.length,target.length)<5||Math.abs(word.length-target.length)>2||
    word.slice(0,3)!==target.slice(0,3))return false
 const skeleton=s=>s.replace(/[aeiou]/g,'')
 if(skeleton(word)!==skeleton(target)||skeleton(word).length<3)return false
 let row=Array.from({length:target.length+1},(_,i)=>i)
 for(const x of word){
   const next=[row[0]+1]
   for(let j=0;j<target.length;j++)next.push(Math.min(row[j+1]+1,next[j]+1,row[j]+Number(x!==target[j])))
   row=next
 }
 return row.at(-1)<=(target.length>=7?2:1)
}
// Only accept less literal spellings after a direct match or a spelling
// that differs only by a silent vowel for this kana in the same chapter.
function established(word,target,k,seen){
 if(seen?.get(k)!==target||word.length<5||word.slice(0,3)!==target.slice(0,3))return false
 if(k.endsWith('ス')&&/[aeiou]$/.test(word)&&target.endsWith('s')&&
    word.slice(0,-1).length>=5&&word.slice(0,-1)===target.replace(/[aeiou]+s$/,''))return true
 if(!/[ラリルレロ]/.test(k)||Math.abs(word.length-target.length)>1)return false
 const consonants=s=>s.toLowerCase().replace(/l/g,'r').replace(/[aeiou]/g,'')
 return consonants(word).length>=3&&consonants(word)===consonants(target)&&
    word.replace(/u/g,'').replace(/l/g,'r')===target.replace(/u/g,'').replace(/l/g,'r')
}
export function catalogTerms(match,blocks,local={},reviews=[],references,seen){
 const terms={}
 if(!Number.isSafeInteger(match?.id)||match.id<=0)return terms
 const entries=Object.entries(match.names||{}).filter(([jp,en])=>kana(jp)&&name(en))
 const protectedKeys=Object.keys(local).filter(Boolean)
 for(const b of blocks){
   if(!b.on||!b.en||b.extra||b.corrected||b.sourceEdited||b.approved||b.truncated||b.literal||
      !(b.ocrScore>=.9)||!b.jp||reviews?.some(r=>r.index===b.index))continue
   const raw=b.jp.normalize('NFKC')
   if(protectedKeys.some(k=>raw.includes(k.normalize('NFKC'))))continue
   const [jp,en]=Array.isArray(match.label)?match.label:[]
   if(raw===jp&&title(jp)&&title(en)&&/[ぁ-龯]/.test(jp)&&/^[A-Za-z0-9]/.test(en)){
     b.localText??=b.en;b.en=en;b.catalogTitle=true
     delete b.speaker;delete b.speakerId;delete b.speakerSuggestion;delete b.speakerEvidence
     continue
   }
   const words=[...b.en.matchAll(/(?<![\p{L}-])[A-Z][a-z]{2,}(?=(?:-(?:san|kun|chan|sama|sensei)\b)|(?![\p{L}-]))/gu)]
   for(const [k,v] of entries){
     if(!raw.includes(k)||!new RegExp('(?:^|[^ァ-ヺー・])'+k+'(?![ァ-ヺー・])').test(raw))continue
     // A source mention does not establish who is speaking.
     if(references)references.push({index:b.index,jp:k,name:v})
     const target=v.split(' ')[0]
     const candidates=words.filter(([word])=>(word.length>=4&&variant(word,target,k))||established(word,target,k,seen)||titledVariant(word,target,k,raw,b.en))
     if(candidates.length!==1)continue
     const [word]=candidates[0]
     if(entries.some(([other,alt])=>alt.split(' ')[0]!==target&&(variant(word,alt.split(' ')[0],other)||established(word,alt.split(' ')[0],other,seen)||titledVariant(word,alt.split(' ')[0],other,raw,b.en))))continue
     if(v.includes(' ')&&!b.en.includes(word+v.slice(target.length)))continue
     terms[k]=v
     if(word===target||word.replace(/o(?=u)/g,'')===target.replace(/o(?=u)/g,''))seen?.set(k,target)
     if(word===target)continue
     b.localText??=b.en
     b.en=b.en.replace(new RegExp('(?<![\\p{L}-])'+word+'(?=(?:-(?:san|kun|chan|sama|sensei)\\b)|(?![\\p{L}-]))','u'),target)
   }
 }
 return terms
}

// A detector can join horizontal credits and an illustrated chapter number.
// Require both source names and the title page layout before splitting the box.
function gaps(arr,min){
 const out=[]
 for(let i=0;i<arr.length;i++){
   if(arr[i])continue
   const start=i
   while(i<arr.length&&!arr[i])i++
   if(start>0&&i<arr.length&&i-start>=min)out.push([start,i])
 }
 return out
}
export async function creditRows(page,blocks,vision,match,protectedTerms){
 const credits=match?.credits
 const author=credits?.['Original Story']||credits?.Story,artist=credits?.['Story & Art']||credits?.Art,design=credits?.['Character Design']
 // Two stacked bylines are often read as a single sentence. Require
 // evidence for both names, allowing one alternate glyph in the second.
 if([author,artist].every(v=>Array.isArray(v)&&/^[ぁ-龯ー]{2,18}$/.test(v[0])&&name(v[1]))){
   for(const b of blocks){
     if(b.extra||b.sourceEdited||b.approved||b.truncated||!(b.w>b.h&&b.h>=30&&b.ocrScore>=.7))continue
     const raw=b.jp||'',prefix='原作'+author[0]
     if(!raw.startsWith(prefix)||protectedTerms.some(k=>k&&(raw.includes(k)||artist[0].includes(k))))continue
     const matches=s=>{
       const rest=s.slice(prefix.length).replace(/[.…。\s]+$/u,'')
       const pos=rest.indexOf(artist[0])
       if(pos<0||!/^(?:漫画|作画|[.…。\s]{2,}[ぁ-ん一-龯]{0,3})$/u.test(rest.slice(0,pos)))return false
       const tail=rest.slice(pos+artist[0].length)
       return !tail||tail===artist[0].at(-1)
     }
     if(!matches(raw)&&!(b.ocrAlternatives||[]).some(([p,c,a])=>p.length>=prefix.length&&raw.startsWith(p+c)&&matches(p+a+raw.slice(p.length+c.length))))continue
     b.catalogCredit='Story: '+author[1]+'\nArt: '+artist[1]
     b.literal=b.catalogCredit
     b.creditSource=match.id
   }
 }
 if(![author,artist,design].every(v=>Array.isArray(v)&&/^[ぁ-龯ー]{2,18}$/.test(v[0])&&name(v[1])))return
 for(const b of blocks.slice()){
   const raw=b.jp?.normalize('NFKC')||''
   if(b.extra||b.w<b.h||b.h<60||!/^原作.+キャラクター.+第.{1,10}話/.test(raw)||
      !raw.includes(author[0])||raw.indexOf(artist[0])<=raw.indexOf(author[0])||
      protectedTerms.some(k=>k&&raw.includes(k)))continue
   const {x,y,w,h}=b
   const pixels=page.getContext('2d').getImageData(x,y,w,h).data
   const rows=new Uint32Array(h),cols=new Uint32Array(w)
   for(let i=0;i<w*h;i++)if(pixels[i*4]<150)rows[Math.floor(i/w)]++
   const spaces=gaps(rows,h*.05)
   if(spaces.length!==2)continue
   const [[,middle],[end,bottom]]=spaces
   if(bottom<h*.4||bottom>h*.8||end-middle<h*.1)continue
   for(let i=bottom*w;i<w*h;i++)if(pixels[i*4]<150)cols[i%w]++
   const divide=gaps(cols,w*.04).filter(([a,z])=>a>w*.15&&z<w*.7)
   if(divide.length!==1)continue
   const left=divide[0][1]
   const detail={x,y:y+middle,w,h:end-middle}
   const heading={x:x+left,y:y+bottom,w:w-left,h:h-bottom,confidence:b.confidence,extra:false}
   await vision.ocr(page,[detail,heading])
   if(!detail.jp?.normalize('NFKC').includes(design[0])||detail.ocrScore<.88||
      !(heading.ocrScore>=.93)||!/[一-龯ぁ-んァ-ヺ]/.test(heading.jp)||heading.truncated)continue
   heading.creditParent=blocks.indexOf(b)
   b.rawOCR=b.jp
   b.jp=raw.slice(0,raw.lastIndexOf('第'))
   b.h=end
   b.catalogCredit='Story: '+author[1]+'\nArt: '+artist[1]+'\nCharacter design: '+design[1]
   b.literal=b.catalogCredit
   b.creditSource=match.id
   blocks.push(heading)
 }
}

// Preserve the region indices saved by the editor even when search is off.
export function restoreCredits(blocks,saved){
 for(const part of saved.filter(b=>Number.isInteger(b.creditParent)).sort((a,b)=>a.index-b.index)){
   const parent=blocks[part.creditParent]
   const old=saved.find(b=>b.index===part.creditParent)
   if(!parent||!old?.catalogCredit||old.rawOCR!==parent.jp||old.x!==parent.x||old.y!==parent.y||
      part.index!==blocks.length||old.h<=0||old.h>=parent.h||part.y<parent.y+old.h||
      part.x<parent.x||part.w<=0||part.h<=0||part.x+part.w>parent.x+parent.w||
      part.y+part.h>parent.y+parent.h)continue
   const {x,y,w,h,confidence,ocrScore,creditParent}=part
   blocks.push({x,y,w,h,confidence,ocrScore,creditParent,extra:false,jp:part.jp})
   Object.assign(parent,{h:old.h,rawOCR:parent.jp,jp:old.jp,catalogCredit:old.catalogCredit,creditSource:old.creditSource})
   if(!old.sourceEdited)parent.literal=old.catalogCredit
 }
}

// A stylized logo can be recognized only in part. Match the printed
// kanji segment, never append the catalog subtitle or invent a speaker.
export function matchHeading(blocks,match,width,glossary={}){
 const source=match?.native||match?.label?.[0]
 const native=typeof source==='string'?source.split(/[～〜:：]/)[0]:''
 if(!title(native)||!blocks.some(b=>!b.extra&&/^第[0-9]{1,4}話/.test(b.jp)&&b.ocrScore>=.75))return
 const runs=native.match(/[一-龯]{6,}/g)||[]
 if(!runs.length)return
 for(const b of blocks){
   if(b.extra||b.sourceEdited||b.approved||b.corrected||b.truncated||!(b.ocrScore>=.48&&b.ocrScore<.82)||
      b.w<width*.3||b.h<width*.075||b.w<2.5*b.h||!b.jp||/[ぁ-んァ-ヶ]{3}|[0-9]/.test(b.jp))continue
   const candidates=runs.filter(t=>{
     const printed=b.jp.replace(/[^ぁ-んァ-ヶ一-龯]/gu,'')
     if(Math.abs(t.length-printed.length)>2||!/^[一-龯]{4}/.test(printed))return false
     let longest=0
     for(let offset=-1;offset<=1;offset++){
       let streak=0
       for(let i=0;i<t.length;i++){
         streak=printed[i+offset]===t[i]?streak+1:0
         longest=Math.max(streak,longest)
       }
     }
     return longest>=4&&longest*2>=Math.max(t.length,printed.length)
   })
   if(candidates.length!==1||Object.keys(glossary).some(k=>k&&(b.jp.includes(k)||candidates[0].includes(k))))continue
   b.rawOCR??=b.jp
   b.jp=candidates[0]
   b.catalogHeading=true
   b.display=true
   delete b.ocrAlternatives
 }
}

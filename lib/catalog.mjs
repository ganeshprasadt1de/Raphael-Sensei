import {Worker,workerData,parentPort,isMainThread} from 'node:worker_threads'
import fs from 'node:fs'
import path from 'node:path'

// Only transport failures expire. A completed search includes a confirmed miss.
const lifetime=data=>data.failed?60000:Infinity
const key=s=>typeof s==='string'?s.normalize('NFKC').toLowerCase().replace(/[\s.'’・:‐-―-]/gu,''):''
const name=s=>typeof s==='string'&&/^[A-Z][A-Za-z'’.-]*(?: [A-Z][A-Za-z'’.-]*){0,4}$/.test(s)&&s.length<=64
const kana=s=>typeof s==='string'&&/^[ァ-ヺー]{3,}(?:・[ァ-ヺー]{2,})*$/.test(s)&&s.length<=50
const title=s=>typeof s==='string'&&s.length<=140&&/^[\p{L}\p{M}\p{N} \[\]【】.,:!?'"‘’“”()〜~&+・ー-]+$/u.test(s)&&key(s).length>=3
export function matchSeries(query,media){
 if(!title(query)||!Array.isArray(media))return null
 const queryKey=key(query)
 const exact=media.filter(m=>Number.isSafeInteger(m?.id)&&m.id>0&&[m.title?.romaji,m.title?.native,m.title?.english].some(t=>key(t)===queryKey))
 // A ZIP may omit a subtitle. Only accept a long, unique main title.
 if(!exact.length&&queryKey.length>=18&&media.length===1){
   const only=media[0]
   if(Number.isSafeInteger(only?.id)&&only.id>0&&[only.title?.romaji,only.title?.english,only.title?.native]
      .some(t=>typeof t==='string'&&key(t.split(/:\s+|：|～/)[0])===queryKey))exact.push(only)
 }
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
   if(!['Original Story','Story & Art','Character Design','Art'].includes(edge?.role)||!name(n?.full)||typeof n?.native!=='string')continue
   const jp=n.native.normalize('NFKC').replaceAll(' ','')
   if(/^[ぁ-龯ー]{2,18}$/.test(jp))credits[edge.role]=Object.hasOwn(credits,edge.role)?null:[jp,n.full]
 }
 return {id,names,label,credits,cover:exact[0].coverImage?.large||null}
}

const search=`query($q:String!){Page(perPage:3){media(search:$q,type:MANGA,format:MANGA){id coverImage{large} title{romaji native english} staff(perPage:8,sort:RELEVANCE){edges{role node{name{full native}}}} characters(perPage:50,sort:[ROLE,RELEVANCE]){nodes{id name{full first last native}}}}}}`
async function lookup(q){
 const res=await fetch('https://graphql.anilist.co',{method:'POST',redirect:'error',
   headers:{'Content-Type':'application/json','Accept':'application/json'},
   body:JSON.stringify({query:search,variables:{q}}),signal:AbortSignal.timeout(3500)})
 if(!res.ok)throw Error('catalog unavailable')
 const json=await res.json()
 if(json.errors||!Array.isArray(json.data?.Page?.media))throw Error('invalid response')
 return matchSeries(q,json.data.Page.media)
}
if(!isMainThread&&workerData?.task==='series-search'){
 try{parentPort.postMessage({match:workerData.novel?await (await import('./universe.mjs')).lookupNovel(workerData.title):await lookup(workerData.title)})}
 catch{parentPort.postMessage({failed:true})}
}

export function startSearch(folder,q,enabled,background=false,novel=false,refresh=false){
 const state={status:'off'}
 if(enabled!==true||!title(q))return state
 const version=novel?4:3
 const file=path.join(folder,'.cache',novel?'universe-search.json':'series-search.json')
 const series=path.join(folder,'series.json')
 const tracked=fs.existsSync(series)
 if(fs.lstatSync(path.dirname(file),{throwIfNoEntry:false})?.isSymbolicLink())return state
 let previous
 const label=novel?'Novel search':'Series search'
 try{
   const data=JSON.parse(fs.readFileSync(file,'utf8'))
   if(refresh&&novel&&data.title===q&&data.version===version&&Array.isArray(data.match?.terms)&&Array.isArray(data.match?.names))previous=data.match
   if(!refresh&&(data.failed===true||data.match===null||data.match)&&data.version===version&&data.title===q&&data.time<=Date.now()&&Number.isFinite(data.time)&&Date.now()-data.time<lifetime(data)&&(!data.match||(novel?Array.isArray(data.match.terms)&&Array.isArray(data.match.names):Number.isSafeInteger(data.match.id)))){
     return {expires:data.time+lifetime(data),status:data.failed?'unavailable':data.match?'cached':'unmatched',match:data.match}
   }
 }catch{}
 state.status='pending'
 let worker
 try{worker=new Worker(new URL(import.meta.url),{execArgv:[],workerData:{task:'series-search',title:q,novel}})}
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

// Apply evidence after generation. Prompt changes can alter unrelated translations.
function variant(word,target){
 if(word===target)return true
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
export function catalogTerms(match,blocks,local={},reviews=[]){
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
   const words=[...b.en.matchAll(/(?<![\p{L}-])[A-Z][a-z]{4,}(?![\p{L}-])/gu)]
   for(const [k,v] of entries){
     if(!raw.includes(k)||!new RegExp('(?:^|[^ァ-ヺー・])'+k+'(?![ァ-ヺー・])').test(raw))continue
     const target=v.split(' ')[0]
     const candidates=words.filter(([word])=>variant(word,target))
     if(candidates.length!==1)continue
     const [word]=candidates[0]
     if(word===target||entries.some(([,alt])=>alt.split(' ')[0]!==target&&variant(word,alt.split(' ')[0])))continue
     if(v.includes(' ')&&!b.en.includes(word+v.slice(target.length)))continue
     b.localText??=b.en
     b.en=b.en.replace(new RegExp('(?<![\\p{L}-])'+word+'(?![\\p{L}-])','u'),target)
     terms[k]=v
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
 const author=credits?.['Original Story'],artist=credits?.['Story & Art']||credits?.Art,design=credits?.['Character Design']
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

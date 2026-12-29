// Read the Universe registry as data. Never load remote extension code.
const origin='https://novelbuddy.me'
const key=s=>s.normalize('NFKC').toLowerCase().replace(/\bwo\b/g,'o').replace(/[^\p{L}\p{N}]/gu,'')
const slug=/^\/titles\/[a-zA-Z0-9-]{3,220}$/
const term=/^[A-Za-z]{2,20}(?: [A-Za-z]{2,20}){0,3}$/
export function novelMatch(title,rows){
 const target=key(title)
 if(target.length<5||!Array.isArray(rows))return null
 const exact=rows.filter(r=>{
   if(!r||typeof r.name!=='string'||typeof r.url!=='string'||r.isRaw!==false||r.isMtl!==false||r.isDeleted||!slug.test(r.url))return false
   if(/\b(?:WN|web\s*novel)\b/i.test(r.name))return false
   const aliases=String(r.altName||'').split(/[,;|、]/)
   // A comma can be part of a title. Only join consecutive complete aliases.
   return [r.name,...aliases,...aliases.slice(1).map((a,i)=>aliases[i]+' '+a)]
     .some(a=>typeof a==='string'&&key(a.replace(/\s*\((?:LN|light novel)\)$/i,''))===target)
 })
 if(exact.length!==1)return null
 const r=exact[0],summary=String(r.summary||'').slice(0,6000).replace(/<[^>]*>/g,' ')
 const pairs=[...summary.matchAll(/(?<!\p{L})([A-Z][a-zà-öø-ÿ]{1,16}) ([A-Z][a-zà-öø-ÿ]{1,16})(?!\p{L})/gu)]
 const names=[...new Set(pairs.flatMap(m=>m.slice(1)).filter(n=>/^[A-Z][a-z]{4,}$/.test(n)))]
 const terms=[...new Set([...summary.matchAll(/\[([A-Za-z ]{5,48})\]/g)].map(m=>m[1]).filter(t=>term.test(t)).map(t=>t.replace(/\b[a-z]/g,c=>c.toUpperCase())))]
 return names.length||terms.length?{url:r.url,names:names.slice(0,24),terms:terms.slice(0,16)}:null
}
async function get(url,signal){
 const res=await fetch(url,{signal,redirect:'error'})
 if(!res.ok)throw Error('Source unavailable')
 let size=0
 const chunks=[]
 for await(const part of res.body){
   if((size+=part.length)>2000000)throw Error('Response too large')
   chunks.push(part)
 }
 return Buffer.concat(chunks).toString()
}
// Public publisher feeds expose recent items only. Keep the provider URL
// pinned and treat all incoming strings as untrusted text.
export function feedMatch(title,xml){
 if(!/<rss\b/i.test(xml))throw Error('Missing feed')
 const rows=[]
 for(const [,item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)){
   const link=item.match(/<link>https:\/\/www\.asianhobbyist\.com\/([a-z0-9-]+)\/[a-z0-9-]+\/<\/link>/i)?.[1]
   if(!link)continue
   const category=item.match(/<category><!\[CDATA\[([^\]]+)\]\]><\/category>/)?.[1]
   if(!category||![category,link].some(n=>key(n)===key(title)))continue
   const summary=item.match(/<description><!\[CDATA\[([\s\S]*?)\]\]><\/description>/)?.[1]
   if(summary)rows.push({link,category,summary})
 }
 if(new Set(rows.map(r=>r.link)).size!==1)return null
 const first=rows[0]
 const m=novelMatch(title,[{name:first.category,altName:first.link,url:'/titles/'+first.link,isRaw:false,isMtl:false,summary:rows.map(r=>r.summary).join(' ')}])
 return m&&{...m,provider:'Asian Hobbyist'}
}
export async function lookupNovel(title){
 const signal=AbortSignal.timeout(4500)
 const registry=JSON.parse(await get('https://repo.shosetsu.app/universe/index.json',signal))
 if(!registry.scripts.some(s=>s.id===951&&s.fileName==='AsianHobbyist'&&s.lang==='en'))throw Error('Unknown source')
 return feedMatch(title,await get('https://www.asianhobbyist.com/feed/',signal))
}


// Only reconcile spellings already supported by the Japanese and the draft.
const phonemes=s=>s.toLowerCase().replace(/g(?=[iey])/g,'j').replace(/c(?=[aou]|\b)/g,'k').replace(/([aeiou])r(?=[^aeiou]|$)/g,'$1').replace(/l/g,'r').replace(/th/g,'s')
const sound=s=>phonemes(s).replace(/[aeiou ]/g,'').replace(/(.)\1/g,'$1')
function close(a,b){
 if(Math.abs(a.length-b.length)>1)return false
 if(a.length<b.length)return close(b,a)
 let i=0
 while(i<b.length&&a[i]===b[i])i++
 return i>=3&&a.slice(i+1)===b.slice(i+Number(a.length===b.length))
}
export function novelTerms(match,blocks,local,reviews,roman){
 if(!match||typeof match.url!=='string'||!slug.test(match.url)||!Array.isArray(match.names)||!Array.isArray(match.terms))return
 const changes=[]
 for(const b of blocks){
   if(!b.on||!b.jp||!b.en||b.extra||b.corrected||b.sourceEdited||b.approved||b.truncated||b.literal||
     b.catalogTitle||b.catalogCredit||b.localText||b.nameReadings||!(b.ocrScore>=.9)||reviews?.some(r=>r.index===b.index))continue
   const raw=b.jp.normalize('NFKC')
   if(Object.keys(local).some(k=>raw.includes(k.normalize('NFKC'))))continue
   const kana=[...raw.matchAll(/[ァ-ヺー]{3,}/g)]
   if(kana.length!==1)continue
   const jp=kana[0][0]
   const reading=roman(jp.replace(/[ーッ]/g,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)))
   if(!reading||sound(reading).length<3)continue
   const candidates=[...match.terms,...match.names].filter(t=>typeof t==='string'&&term.test(t)&&sound(t)===sound(reading))
   if(candidates.length!==1)continue
   const target=candidates[0]
   let en=b.en
   if(match.terms.includes(target)){
     const hits=[...en.matchAll(new RegExp('\\b'+target+'\\b','gi'))]
     if(hits.length!==1)continue
     en=en.slice(0,hits[0].index)+target+en.slice(hits[0].index+target.length)
     // Standalone quoted labels with a sentence particle are complete utterances.
     const label=raw.match(/^[「『〝“"]([ァ-ヺー]+)[」』〟”"]よ[。！!]?$/u)
     if(label&&new RegExp('^["“〝]'+target+'["”〟](?: yo|,)$','i').test(en))en='“'+target+'.”'
   }else{
     // A name variant must agree with the printed vowels too. Final kana
     // can supply an extra vowel after a foreign consonant.
     const spoken=phonemes(reading),expected=phonemes(target)
     const pattern=expected.replace(/([ksrmbgpt])(?=[^aeiou])/g,'$1u?')
     if(!new RegExp('^'+pattern+'[ou]?$').test(spoken))continue
     const hits=[...en.matchAll(/\b[A-Z][a-z]{4,}\b/g)].filter(([w])=>w!==target&&close(w,target)&&sound(w)===sound(target))
     if(hits.length!==1||en.includes(target))continue
     en=en.replace(new RegExp('\\b'+hits[0][0]+'\\b'),target)
   }
   if(en===b.en)continue
   changes.push({index:b.index,jp,target})
   b.localText=b.en
   b.en=en
 }
 if(changes.length)return {url:match.provider==='Asian Hobbyist'?'https://www.asianhobbyist.com/'+match.url.slice(8)+'/':origin+match.url,changes}
}

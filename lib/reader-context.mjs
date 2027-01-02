import {roman} from './roman.mjs'
import {senses} from './dictionary.mjs'
import {DatabaseSync} from 'node:sqlite'

export const retention=7*24*60*60*1000

// The key is scoped to the installation, origin and series. Never persist
// source URLs, images or credentials. Removing the series removes its pages.
export function readerContext(file,now=Date.now){
 const db=new DatabaseSync(file)
 db.exec(`PRAGMA busy_timeout=1000;
   PRAGMA journal_mode=WAL;
   PRAGMA synchronous=NORMAL;
   PRAGMA secure_delete=ON;
   PRAGMA foreign_keys=ON;
   CREATE TABLE IF NOT EXISTS reads (id TEXT PRIMARY KEY, seen INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS spellings (
     series TEXT REFERENCES reads(id) ON DELETE CASCADE,
     kana TEXT NOT NULL, spelling TEXT NOT NULL, ordinal REAL NOT NULL,
     PRIMARY KEY(series,kana));
   CREATE TABLE IF NOT EXISTS dialogue (
     series TEXT REFERENCES reads(id) ON DELETE CASCADE,
     page TEXT NOT NULL, chapter TEXT NOT NULL, ordinal REAL, lines TEXT NOT NULL,
     PRIMARY KEY(series,page));
   CREATE INDEX IF NOT EXISTS byChapter ON dialogue(series,ordinal);`)
 const prune=db.prepare('DELETE FROM reads WHERE seen<=?')
 const touch=db.prepare('UPDATE reads SET seen=? WHERE id=? AND seen>?')
 const get=db.prepare(`SELECT lines FROM dialogue JOIN reads ON reads.id=dialogue.series
   WHERE series=? AND seen>? AND chapter<>? AND ordinal<? ORDER BY ordinal DESC,dialogue.rowid DESC LIMIT 128`)
 const start=db.prepare('INSERT INTO reads VALUES(?,?) ON CONFLICT(id) DO UPDATE SET seen=excluded.seen')
 const put=db.prepare('INSERT OR REPLACE INTO dialogue VALUES(?,?,?,?,?)')
 const remember=db.prepare(`INSERT INTO spellings VALUES(?,?,?,?)
   ON CONFLICT(series,kana) DO UPDATE SET spelling=excluded.spelling,ordinal=excluded.ordinal
   WHERE excluded.ordinal<spellings.ordinal`)
 const names=db.prepare(`SELECT kana, spelling FROM spellings JOIN reads ON reads.id=spellings.series
   WHERE series=? AND seen>? AND ordinal<=?`)
 function expire(){prune.run(now()-retention)}
 expire()
 const timer=setInterval(expire,3600000).unref()
 return {
   close(){clearInterval(timer);db.close()},
   expire,
   touch(id){const t=now();touch.run(t,id,t-retention)},
   spellings({archive,ordinal}){
     if(!Number.isFinite(ordinal))return {}
     return Object.fromEntries(names.all(archive,now()-retention,ordinal).map(r=>[r.kana,r.spelling]))
   },
   prior({archive,chapter,ordinal}){
     this.touch(archive)
     if(!Number.isFinite(ordinal))return []
     return get.all(archive,now()-retention,chapter,ordinal).reverse().flatMap(row=>JSON.parse(row.lines))
       .filter(line=>/[ァ-ヶ][ァ-ヶー]{2,}/.test(line.split(' → ')[0]))
   },
   record({archive,chapter,ordinal},page){
     if(!page?.lines.length)return
     db.exec('BEGIN IMMEDIATE')
     try{
       const t=now()
       prune.run(t-retention)
       start.run(archive,t)
       // Keep a direct, phonetic address independent of replaceable page drafts.
       if(Number.isFinite(ordinal))for(const anchor of pageNames(page))remember.run(archive,...anchor,ordinal)
       put.run(archive,page.id,chapter,ordinal,JSON.stringify(page.lines))
       db.exec('COMMIT')
     }catch(e){db.exec('ROLLBACK');throw e}
   }
 }
}

export function* pageNames(page){
 for(const [i,line] of page.lines.entries()){
   const [jp,en]=line.split(' → ')
   const anchor=directAddress(jp,en)||(page.answers?page.answers[i]:answerName(page.lines,i,jp,en))
   if(anchor)yield anchor
 }
}

export function reliableLine(b){
 return b.on&&!b.extra&&!b.sound&&!b.catalogHeading&&!b.catalogCredit&&!b.catalogTitle&&
   !b.truncated&&!b.flags?.length&&b.ocrScore>=.9&&b.jp?.length<=160&&b.en?.length<=260&&b.en&&
   /[ぁ-龯]/.test(b.jp)&&!/[ぁ-龯]/.test(b.en)
}
export function evidence(id,blocks){
 const lines=[],answers={}
 let hasAnswer=false
 for(const [i,b] of blocks.entries()){
   if(!reliableLine(b))continue
   const en=b.localText??b.en
   if(/^[ァ-ヶ]{3,}$/.test(b.jp)){
     hasAnswer=true
     const next=blocks[i+1]
     if(!b.sourceEdited&&!b.corrected&&blocks[i-1]&&reliableLine(blocks[i-1])&&
        next?.on&&!next.extra&&!next.truncated&&next.ocrScore>=.8){
       const answer=answerName(blocks,i,b.jp,en)
       if(answer)answers[lines.length]=answer
     }
   }
   lines.push(b.jp+' → '+en)
   if(lines.length===24)break
 }
 return {id,lines,...hasAnswer&&{answers}}
}


// Require an explicit address and a second independent mention. Spelling
// evidence never identifies a speaker or changes a different word.
const katakana=s=>s.match(/[ァ-ヶ][ァ-ヶー]{2,}/g)||[]
const words=s=>s.match(/(?<!\p{L})[A-Z][a-zāīōūē]{2,}(?!\p{L})/gu)||[]
function similar(a,b,kana){
 const fold=s=>s.normalize('NFD').replaceAll('\u0304','').toLowerCase()
   .replace(/[rl]/g,'r').replace(/([bcdfghjkmnpqrstvwxyz])\1+/g,'$1')
 const x=fold(a),y=fold(b)
 if(x===y)return true
 // A long vowel followed by a kana ending in u can confuse the final
 // vowel. Require the complete romanization in the supporting lines.
 if(kana.includes('ー')&&y.endsWith('u')&&y.length>=4&&x.slice(0,-1)===y.slice(0,-1)&&/[aeio]$/.test(x)){
   const reading=roman(kana.replaceAll('ー','').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)))
   if(reading===b)return true
 }
 if(kana.includes('ー')&&/[クグスズツフブプムル]$/.test(kana)&&(x+'u'===y||y+'u'===x))return true
 return Math.min(x.length,y.length)>=5&&(x+'e'===y||y+'e'===x)
}
const addressed=(key,jp)=>new RegExp(key+'(?:くん|さん|様|ちゃん|殿|君)|^'+key+'(?:[!?！？、…]|[.・]{2,})').test(jp)
// A consonant cluster may be written with an extra u in kana. Check both
// spellings against the actual reading before counting a variant as support.
const kanaReading=kana=>roman(kana.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)))
function phonetic(kana){
 const reading=kanaReading(kana)
 if(!reading||reading.length<5)return ()=>false
 const pattern=new RegExp('^'+reading.toLowerCase().replace(/u(?=[bcdfghjklmnpqrstvwxyz])/g,'u?').replace(/r/g,'[rl]')+'$','i')
 return word=>pattern.test(word)
}
function titleReading(jp,key){
 const title=jp.split(key)[1]?.match(/^[一-龯]{1,3}長/)?.[0]
 if(!title||!/(?:head|president|chief|leader|director|captain|manager)/i.test(senses(title)))return
 const spelling=kanaReading(key)
 if(spelling?.length>=5&&/[aeiou]{2}$/i.test(spelling))return spelling
}
function vowelVariant(word,target){
 if(word===target.slice(0,-1))return true
 if(word.length!==target.length)return false
 const i=target.length-2
 return word.slice(0,i)===target.slice(0,i)&&/[aeiou]/.test(word[i])&&word.at(-1)===target.at(-1)||
   word===target.slice(0,i-1)+target[i]+target[i-1]+target[i+1]
}
function directAddress(jp,en){
 const keys=katakana(jp)
 if(keys.length!==1||!en||!addressed(keys[0],jp))return
 const hits=words(en).filter(phonetic(keys[0]))
 if(hits.length===1)return [keys[0],hits[0]]
}
// A bare word alone could be a caption. Require the previous question,
// a repeated name in the following bubble and a phonetic answer.
function answerName(lines,i,jp,en){
 if(!/^[ァ-ヶ]{3,}$/.test(jp)||!en||!phonetic(jp)(en.replace(/[.！!…]+$/,'')))return
 const text=row=>typeof row==='string'?row.split(' → ')[0]:row?.jp
 if(!/[?？]$/.test(text(lines[i-1])||'')||!text(lines[i+1])?.includes(jp))return
 return [jp,en.replace(/[.！!…]+$/,'')]
}
function closeSpelling(word,target,key,matchesKana){
 if(similar(word,target,key)||matchesKana(word))return true
 const fold=s=>s.toLowerCase().replace(/l/g,'r')
 const a=fold(word),b=fold(target)
 if(b.length<5)return false
 if(!key.endsWith('ン')&&a===b+'n')return true
 // A vowel may swap places with an adjacent liquid in a consonant cluster.
 return a.length===b.length&&b.replace(/([aeiou])r(?=[^aeiou])/,'r$1')===a
}
export function alignDialogue(blocks,history,protectedTerms,earlier=[],spellings={}){
 const subjects=new Set(blocks.filter(b=>b.on&&!b.extra&&!b.corrected&&!b.approved).flatMap(b=>katakana(b.jp||'')))
 if(!subjects.size)return
 const unique=new Set(relevantDialogue(blocks,history||[]))
 const anchors={...spellings}
 // A question, name and immediate repetition can establish the spelling
 // within a page, before the next page is sent to the reader.
 for(const [i,b] of blocks.entries()){
   if(!/^[ァ-ヶ]{3,}$/.test(b.jp)||anchors[b.jp]||!i||i+1>=blocks.length)continue
   if(![blocks[i-1],b,blocks[i+1]].every(line=>reliableLine(line)&&!line.corrected&&!line.sourceEdited&&!line.approved))continue
   const answer=answerName(blocks,i,b.jp,b.en)
   if(answer)anchors[b.jp]=answer[1]
 }
 for(const [i,line] of earlier.entries()){
   if(!line.nameEvidence||line.corrected||!line.jp||!line.en||!katakana(line.jp).some(k=>subjects.has(k)))continue
   const en=line.localText??line.en
   unique.add(line.jp+' → '+en)
   const anchor=directAddress(line.jp,en)||answerName(earlier,i,line.jp,en)
   if(anchor)anchors[anchor[0]]??=anchor[1]
 }
 const known=new Set([...unique].flatMap(row=>{
   const jp=row.split(' → ')[0]
   return katakana(jp).filter(key=>addressed(key,jp))
 }))
 for(const b of blocks){
   if(!b.on||b.extra||b.sound||b.catalogTitle||b.catalogHeading||b.catalogCredit||!b.jp||!b.en||b.corrected||b.approved||b.truncated||b.literal||b.sourceEdited||b.localText||!(b.ocrScore>=.9))continue
   const keys=[...new Set(katakana(b.jp))].filter(k=>known.has(k)||anchors[k]||titleReading(b.jp,k))
   if(keys.length!==1||Object.keys(protectedTerms).some(k=>k&&b.jp.includes(k)))continue
   const key=keys[0]
   const matchesKana=phonetic(key)
   const title=titleReading(b.jp,key)
   const targetName=anchors[key]||title
   if(targetName){
     const target=targetName
     const hits=words(b.en).filter(w=>closeSpelling(w,target,key,matchesKana)||title===target&&vowelVariant(w,target))
     if(hits.length===1&&hits[0]!==target){
       b.localText=b.en
       b.en=b.en.replace(new RegExp('(?<!\\p{L})'+hits[0]+'(?!\\p{L})','u'),target)
     }
     continue
   }
   const equivalent=(a,b)=>similar(a,b,key)||matchesKana(a)&&matchesKana(b)
   const current=words(b.en)
   if(!current.length)continue
   const candidates=new Map()
   for(const line of unique){
     const [jp,en]=line.split(' → ')
     if(!en||!jp.includes(key)||katakana(jp).join()!==key)continue
     const hits=words(en).filter(w=>current.some(v=>equivalent(v,w)))
     if(hits.length!==1)continue
     const word=hits[0]
     const count=candidates.get(word)||{seen:new Set(),address:false}
     count.seen.add(jp)
     if(addressed(key,jp))count.address=true
     candidates.set(word,count)
   }
   const ranked=[...candidates].sort((a,b)=>b[1].seen.size-a[1].seen.size)
   if(!ranked.length)continue
   let [target,top]=ranked[0]
   if(!top.address||top.seen.size<2||top.seen.size<2*(ranked[1]?.[1].seen.size||0)){
     const anchors=ranked.filter(([,v])=>v.address)
     if(anchors.length!==1||!ranked.every(([word])=>matchesKana(word)))continue
     if(new Set(ranked.flatMap(([,v])=>[...v.seen])).size<2)continue
     target=anchors[0][0]
   }
   const matches=current.filter(w=>equivalent(w,target))
   if(matches.length!==1||matches[0]===target)continue
   b.localText=b.en
   b.en=b.en.replace(new RegExp('(?<!\\p{L})'+matches[0]+'(?!\\p{L})','u'),target)
 }
}

export function relevantDialogue(blocks,lines){
 const keys=new Set(blocks.filter(b=>!b.extra&&!b.corrected&&!b.approved).flatMap(b=>katakana(b.jp||'')))
 if(!keys.size)return []
 return lines.filter(line=>katakana(line.split(' → ')[0]).some(k=>keys.has(k)))
}

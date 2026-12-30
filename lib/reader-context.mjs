import {roman} from './roman.mjs'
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
 function expire(){prune.run(now()-retention)}
 expire()
 const timer=setInterval(expire,3600000).unref()
 return {
   close(){clearInterval(timer);db.close()},
   expire,
   touch(id){const t=now();touch.run(t,id,t-retention)},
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
       put.run(archive,page.id,chapter,ordinal,JSON.stringify(page.lines))
       db.exec('COMMIT')
     }catch(e){db.exec('ROLLBACK');throw e}
   }
 }
}

export function evidence(id,blocks){
 const lines=blocks.filter(b=>b.on&&!b.extra&&!b.sound&&!b.catalogHeading&&!b.catalogCredit&&!b.catalogTitle&&
   !b.truncated&&!b.flags?.length&&b.ocrScore>=.9&&b.jp?.length<=160&&b.en?.length<=260&&b.en&&
   /[ぁ-龯]/.test(b.jp)&&!/[ぁ-龯]/.test(b.en))
   .slice(0,24).map(b=>b.jp+' → '+(b.localText??b.en))
 return {id,lines}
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
const addressed=(key,jp)=>new RegExp(key+'(?:くん|さん|様|ちゃん|殿|君)|^'+key+'[!?！？、]').test(jp)
export function alignDialogue(blocks,history,protectedTerms){
 if(!history?.length)return
 const unique=new Set(relevantDialogue(blocks,history))
 const known=new Set([...unique].flatMap(row=>{
   const jp=row.split(' → ')[0]
   return katakana(jp).filter(key=>addressed(key,jp))
 }))
 for(const b of blocks){
   if(!b.on||b.extra||b.sound||b.catalogTitle||b.catalogHeading||b.catalogCredit||!b.jp||!b.en||b.corrected||b.approved||b.truncated||b.literal||b.sourceEdited||b.localText||!(b.ocrScore>=.9))continue
   const keys=[...new Set(katakana(b.jp))].filter(k=>known.has(k))
   if(keys.length!==1||Object.keys(protectedTerms).some(k=>k&&b.jp.includes(k)))continue
   const key=keys[0]
   const current=words(b.en)
   if(!current.length)continue
   const candidates=new Map()
   for(const line of unique){
     const [jp,en]=line.split(' → ')
     if(!en||!jp.includes(key)||katakana(jp).join()!==key)continue
     const hits=words(en).filter(w=>current.some(v=>similar(v,w,key)))
     if(hits.length!==1)continue
     const word=hits[0]
     const count=candidates.get(word)||{seen:new Set(),address:false}
     count.seen.add(jp)
     if(addressed(key,jp))count.address=true
     candidates.set(word,count)
   }
   const ranked=[...candidates].sort((a,b)=>b[1].seen.size-a[1].seen.size)
   if(!ranked.length)continue
   const [target,top]=ranked[0]
   if(target.length<3||!top.address||top.seen.size<2||top.seen.size<2*(ranked[1]?.[1].seen.size||0))continue
   const matches=current.filter(w=>similar(w,target,key))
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

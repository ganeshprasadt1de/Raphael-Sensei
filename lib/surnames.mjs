// Unique surname spellings from MeCab IPADIC Noun.name.csv (field 7 姓,
// fields 0 and 11, 2 to 4 kanji and 3 to 8 kana, ambiguous keys omitted).
// Git blob 963594d122f474146a3acba4abe70e2d71104289, see ipadic-license.txt.
// Additional surname readings only validate katakana already printed in the source.
import lexicon from './surnames.json' with {type:'json'}
// Same IPADIC name file. Keep 名 entries with a unique field 11
// reading (1 to 3 kanji and 2 to 6 katakana) for personal introductions.
import givenNames from './given-names.json' with {type:'json'}
// A place spelling alone is weak evidence. Retain unique readings also
// attested as surnames. MeCab IPADIC Noun.place.csv fields 0 and 11.
// Git blob 3475832240d2cb048e11e24cdb8cfaf4ce5d21b9.
// Exclude homographs from IPADIC Noun.csv (field 0, Git blob
// 525d5c682e43e9a42f4dda69c2387116ddfff633) before inferring a name.
// Given names use field 11 of Noun.name.csv where field 7 is 名.
const {names,extra,places}=lexicon
const ambiguous=new Set(lexicon.ambiguous),given=new Set(lexicon.given)
const kanaNames=new Set([...Object.values(names),...extra])
const syllables='a i u e o ka ki ku ke ko ga gi gu ge go sa shi su se so za ji zu ze zo ta chi tsu te to da ji zu de do na ni nu ne no ha hi fu he ho ba bi bu be bo pa pi pu pe po ma mi mu me mo ya yu yo ra ri ru re ro wa n'.split(' ')
const table=new Map([...'アイウエオカキクケコガギグゲゴサシスセソザジズゼゾタチツテトダヂヅデドナニヌネノハヒフヘホバビブベボパピプペポマミムメモヤユヨラリルレロワン'].map((k,i)=>[k,syllables[i]]))
function romanize(kana){
 let s=''
 for(const k of kana){
   if(!table.has(k))return ''
   s+=table.get(k)
 }
 return s.charAt(0).toUpperCase()+s.slice(1)
}
export function surnameReading(kana){
 return kanaNames.has(kana)?romanize(kana):''
}
// Unique three-kanji given names can run directly into the next word in
// unspaced OCR. Supply a reading before decoding, preserving series terms.
export function givenReadings(text,glossary={}){
 const result=[]
 for(const [key] of text.matchAll(/(?<![一-龯])[一-龯]{3}/gu)){
   const kana=givenNames[key]
   if(!kana||ambiguous.has(key)||places[key]||names[key]||
      Object.keys(glossary).some(k=>k&&(key.includes(k)||k.includes(key))))continue
   let name=''
   for(const c of kana){
     if(table.has(c))name+=table.get(c)
     else if('ャュョ'.includes(c)&&/[kgshtnmbprj]i$/.test(name)){
       name=name.slice(0,-1)+(/(shi|chi|ji)$/.test(name)?'':'y')+'auo'['ャュョ'.indexOf(c)]
     }else{name='';break}
   }
   if(name)result.push(key+' = '+name[0].toUpperCase()+name.slice(1))
 }
 return result
}
export function introductionReading(text,glossary={}){
 const label=text.normalize('NFKC').match(/^([一-龯]{3,7})\s*[(【]?\d{1,3}[歳才][)】]?$/u)?.[1]
 if(!label||Object.keys(glossary).some(k=>k&&label.includes(k)))return
 const matches=[]
 for(let i=2;i<=4&&i<label.length;i++){
   const family=names[label.slice(0,i)],first=givenNames[label.slice(i)]
   if(family&&first)matches.push([romanize(first),romanize(family)])
 }
 if(matches.length===1&&matches[0].every(Boolean))return label+' = '+matches[0].join(' ')
}
export function properReading(jp){
 if(ambiguous.has(jp))return ""
 const kana=names[jp]||places[jp]
 return kana?romanize(kana):''
}
// Only split a complete katakana name if its boundary is unambiguous.
// OCR can merge an i-ending surname with an initial large ヤ, ユ or ヨ.
export function fullName(raw){
 const s=raw.replace(/([ァィゥェォ])([アイウエオ])\2+$/u,'')
 const splits=[]
 for(let i=3;i<=s.length-3;i++){
   const family=s.slice(0,i),first=s.slice(i).replace(/^[ャュョ]/,c=>String.fromCharCode(c.charCodeAt(0)+1))
   if(!kanaNames.has(family)||!given.has(first)&&!(/[トタコミ]$/.test(first)&&given.has(first.slice(0,-1))))continue
   const a=romanize(family),b=romanize(first)
   if(!a||!b||s[i]!==first[0]&&!a.endsWith('i'))continue
   splits.push(a+' '+b.replace(/([uU])u|ou/g,(_,u)=>u||'o'))
 }
 return splits.length===1?splits[0]:''
}
function closeName(word,target,kana){
 if(target.length<5||word.length<5)return false
 if(word===target)return true
 if(kana&&word.startsWith(target)&&/^(?:[aiueo]|shi)$/.test(word.slice(target.length)))return true
 // In compounds, an unvoiced second reading can obscure the first.
 const folded=s=>s.toLowerCase().replace(/tsu/g,'zu').replace(/([a-z])\1+/g,'$1')
 const a=folded(word),b=folded(target)
 if(a===b)return true
 if(b.length<6||a.length<4||a[0]!==b[0])return false
 for(let i=1;i<=b.length-4;i++)if(b.slice(0,i)+b.slice(i+2)===a)return true
 return false
}
export function normalizeSurnames(blocks,protectedNames={},catalog={},earlier=[]){
 const protectedKeys=[...Object.keys(protectedNames),...Object.keys(catalog||{})].filter(Boolean)
 for(const b of blocks){
   if(!b.on||b.extra||b.corrected||b.approved||b.sourceEdited||b.literal||b.truncated||!(b.ocrScore>=.9)||!b.en||!b.jp)continue
   if(protectedKeys.some(k=>b.jp.includes(k)))continue
   // A shouted surname may start with a kana lookalike. Require two
   // bilingual mentions before using the reading for an isolated call.
   const call=b.jp.match(/^[.…]*([ハロカエタ][一-龯]{1,3})ッ?[!！]+$/u)
   if(call&&earlier.length&&/^[A-Za-z -]+!+$/.test(b.en)){
     const key=({ハ:'八',ロ:'口',カ:'力',エ:'工',タ:'夕'})[call[1][0]]+call[1].slice(1)
     const target=names[key]&&romanize(names[key])
     if(target&&!protectedKeys.some(k=>key.includes(k))){
       const token=new RegExp('\\b'+target+'\\b')
       const evidence=new Set(earlier.filter(l=>l.jp?.includes(key)&&token.test(l.en)).map(l=>l.jp))
       if(evidence.size>=2){b.en=b.en.replace(/^[A-Za-z -]+/,target);continue}
     }
   }
   const shout=b.jp.match(/^([ァ-ヶ]{6,})[!！]+$/)
   if(shout&&/^[a-z -]+!+$/i.test(b.en)){
     const full=fullName(shout[1])
     if(full&&b.en.toLowerCase().startsWith(full.split(' ')[0].toLowerCase())){
       b.en=b.en.replace(/^[a-z -]+/i,full)
       continue
     }
   }
   const words=b.en.match(/\b[A-Z][a-z]{4,}\b/g)
   if(!words)continue
   const candidates=[]
   for(const [jp] of b.jp.matchAll(/[一-龯]+|[ァ-ヺー]+/gu)){
     if(ambiguous.has(jp))continue
     const kana=kanaNames.has(jp)
     const reading=kana?jp:names[jp]||places[jp]
     if(!reading)continue
     const target=romanize(reading)
     for(const word of words)if(closeName(word,target,kana)||places[jp]&&word.startsWith(target.slice(0,3))&&word.endsWith(target.slice(3))&&word.length===target.length+2&&target.length>=6)candidates.push({word,target})
   }
   if(candidates.length!==1)continue
   const [{word,target}]=candidates
   if(word===target)continue
   b.en=b.en.replace(new RegExp('\\b'+word+'\\b'),target)
 }
}

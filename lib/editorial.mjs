import {keepTitle,bridge,naturalPhrasing,keepObject,keepNamedTerm} from './continuity.mjs'
import dictionary from './lexicon.json' with {type:'json'}
import {delayedComparison} from './translator.mjs'
const sounds={trembling:'Tremble',shivering:'Shiver',shaking:'Shake',nodding:'Nod',sparkling:'Sparkle',dripping:'Drip',panting:'Pant',sobbing:'Sob',rattling:'Rattle',thumping:'Thump',pounding:'Pound',tapping:'Tap',clapping:'Clap',jiggling:'Jiggle',wobbling:'Wobble',squeezing:'Squeeze'}
const katakana=s=>s.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
export function lexicalEdit(b,blocks,reading){
 const jp=b.jp.normalize('NFKC')
 if(/^[ぁあアァ][んン][♥♡]+$/.test(jp)&&/^an[♥♡!]*$/i.test(b.en))return 'Ah!'
 if(/^[んン]+[もモ][うウー]+[!！.。]*$/.test(jp))return 'Oh, come on!'
 const call=reading(jp).replace(/[.!?]+$/,'')
 const key=call.replace(/[ぁぃぅぇぉ]?ー+(?=んっ*$)/,'').replace(/っ+$/,'')
 const hits=dictionary.entries[key]||[]
 if(/^([ァ-ヶ])ッ[:.・]+(?:\1)/.test(jp)&&(/[アイウエオー]{3}/.test(jp)||/[ァィゥェォ]ー{2,}ン/.test(jp))&&hits.length===1&&hits[0][1]==='call'){
   b.dictionaryId=hits[0][0]
   const word=hits[0][2][0]
   if(/^(?:human|beast|demon|devil|animal|mortal)$/.test(word))return word[0].toUpperCase()+'... '+word+'!'
   return 'You... you '+hits[0][2][0]+'!'
 }
 const k=katakana(jp)
 if(/^[ぁ-ん]{2,4}$/.test(k)&&blocks.some(a=>a!==b&&a.on&&a.jp===b.jp&&Math.abs(a.x-b.x)<Math.max(a.w,b.w)&&Math.abs(a.y-b.y)<3*Math.max(a.h,b.h))){
   const meanings=(dictionary.entries[k+k]||[]).filter(r=>r[1]==='sound')
   if(meanings.length&&new Set(meanings.map(r=>r[0])).size===1){
     b.dictionaryId=meanings[0][0]
     const chosen=meanings.flatMap(r=>r[2]).find(w=>b.en.toLowerCase().includes(sounds[w].toLowerCase()))||meanings[0][2][0]
     if(meanings.length>1)b.flags.push('Ambiguous motion')
     return sounds[chosen]
   }
 }
}
const names=s=>s.match(/\b[A-Z][a-z]+(?:-[A-Z][a-z]+)*\b/g)||[]
export function editPage(blocks,history,glossary,reading){
 const open=b=>b.on&&!b.extra&&!b.corrected&&!b.approved&&!Object.keys(glossary).some(k=>b.jp.includes(k))
 // Split the shared predicate only when both translations repeat it.
 for(let i=1;i<blocks.length;i++){
   const a=blocks[i-1],b=blocks[i]
   if(!delayedComparison(a,b)||!open(a)||!open(b))continue
   if(!/^you(?: (?:really )?(?:do )?look (?:just )?like (?:him|her|them)|['’]re (?:his|her|their) spitting image)[.!…]*$/i.test(a.en))continue
   const split=b.en.match(/^(You (?:look (?:just )?like|resemble)) ((?:the )?[A-Z][^.!?…]+[.!?…]*)$/)
   if(split){a.en=split[1]+'…';b.en=split[2];b.comparisonStart=a.index}
 }
 for(const b of blocks.filter(open)){
   for(const a of history){
     const s=a.spelling
     if(!s||!a.en.includes(s.name)||!b.jp.includes(s.key))continue
     if(!/^[A-Z][a-z]+$/.test(s.old)||!/^[A-Z][a-z]+$/.test(s.name))continue
     b.en=b.en.replace(new RegExp('\\b'+s.old+'\\b','g'),s.name)
   }
   keepNamedTerm(b,history)
   const choice=lexicalEdit(b,blocks,reading)
   if(choice)b.en=choice
   b.en=b.en.replace(/([a-zA-Z])【/g,'$1: 【').replace(/】(?=[A-Za-z])/g,'】 ').replace(/【([^【】]+)】/g,'$1').replace(/\b([Tt]his)[’']s\b/g,'$1 is')
   const prev=blocks[blocks.indexOf(b)-1]
   if(prev&&open(prev))keepObject(prev,b)
   naturalPhrasing(b)
   keepTitle(b,history)
   if(prev&&open(prev))bridge(prev,b)
   const key=b.jp.match(/^([ァ-ヶー]{4,})(?:には|は|が|の|を|に|と)?[.…!?]*$/)?.[1]
   if(!key||!/^([A-Z][a-z]+(?:-[A-Z][a-z]+)*)[.…!?]*$/.test(b.en))continue
   const old=names(b.en)[0]
   if(!old)continue
   const evidence=history.filter(a=>a.jp.match(/[ァ-ヶー]{4,}/g)?.includes(key)).flatMap(a=>names(a.en.slice(1).replace(/^[a-z-]+/,'')).filter(n=>n.length>=4&&n[0].replace('R','L')===old[0].replace('R','L')&&!/^(The|This|That|They|What|When|Then|Here|There|After|Right|Just|Even|Only|Your|From)$/.test(n)))
   const matches=[...new Set(evidence)]
   if(matches.length!==1||matches[0]===old)continue
   for(const a of blocks.filter(open)){
     if(!a.jp.match(/[ァ-ヶー]+/g)?.some(t=>t.length===key.length&&[...t].filter((c,i)=>c!==key[i]).length<=1))continue
     const next=a.en.replace(new RegExp('\\b'+old+'\\b','g'),matches[0])
     if(next!==a.en){a.en=next;a.flags.push('Inferred spelling')}
   }
 }
}

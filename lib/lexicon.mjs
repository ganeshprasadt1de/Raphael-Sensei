import {fullName,properReading} from './surnames.mjs'
import {supportedCompound} from './dictionary.mjs'
// Unambiguous surname calls have no verb for the model to infer. Resolve
// them before batching so the next speaker's dialogue stays in its box.
export function nameCall(b,dict={},keepHonorifics=false){
 if(!(b.ocrScore>=.9)||b.sourceEdited||b.corrected||b.approved||b.catalogHeading||b.truncated||b.extra||b.sound)return
 const m=b.jp?.match(/^([.…]*)([一-龯]{2,4}?)(くん|さん|ちゃん|殿|様)?ッ?([.…!！?？]*)$/u)
 if(!m||m[3]&&keepHonorifics||Object.keys(dict).some(k=>k&&k!==m[2]&&b.jp.includes(k)))return
 const name=Object.hasOwn(dict,m[2])?m[3]&&dict[m[2]]:properReading(m[2])
 if(name&&/^[A-Z][a-zāīōūē]+$/u.test(name))return m[1]+name+m[4].normalize('NFKC')
}
// Present name readings to the translator without rewriting the OCR.
export function mangaReading(source,dict={}){
 source=source.replace(/(^|くん|さん|殿)([一-龯]{2,4})(?=は|が|を|も|殿|くん|さん)/gu,
   (m,prefix,key)=>Object.keys(dict).some(k=>k&&key.includes(k))?m:prefix+(properReading(key)||key))
 // Vertical dialogue has no spaces. A request can put the addressee
 // directly before the person entrusted to them.
 source=source.replace(/^([.…]*)([一-龯]{4,8})(を(?:頼む|お願い|よろしく|任せ))/u,
   (m,pause,names,request)=>{
     const pairs=[]
     for(let i=2;i<=4&&i<=names.length-2;i++){
       const a=names.slice(0,i),b=names.slice(i)
       if(properReading(a)&&properReading(b))pairs.push([a,b])
     }
     if(pairs.length!==1||Object.keys(dict).some(k=>k&&names.includes(k)&&!pairs[0].includes(k)))return m
     return pause+pairs[0].map(k=>dict[k]?k:properReading(k)).join('、')+'のこと'+request
   })
 // A surname before a quoted term denotes the owner. Pass a unique
 // IPADIC reading separately from the dictionary senses of the term.
 // Restore an unmatched closing quotation mark in a possessive label.
 source=source.replace(/^([一-龯]{2,4}の)([一-龯]{2,12})”/u,'$1“$2”')
 source=source.replace(/(?<![一-龯])([一-龯]{2,4})の(?=[「『【“〝”"]?[一-龯]{2,12}[」』】”〟"])/gu,
   (m,key)=>Object.keys(dict).some(k=>k&&key.includes(k))||!properReading(key)?m:properReading(key)+'の')
 if(!/[一-龯ぁ-ん]/.test(source)||!/[ァ-ヶ]{6,}/.test(source))return source
 return source.replace(/[ァ-ヶ]{6,}/g,word=>Object.keys(dict).some(k=>k&&word.includes(k))?word:fullName(word)||word)
}

// Resolve a low confidence glyph only when OCR also proposed the other
// reading and the same term occurs in a matching local context.
export const similarGlyphs={カ:'力',ガ:'力',ロ:'口',エ:'工',タ:'夕'}
export function alignReadings(blocks,history=[],glossary={}){
 const candidates=blocks.filter(b=>b.ocrAlternatives?.length&&!b.extra&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.truncated&&!b.literal)
 if(!candidates.length)return
 const trusted=blocks.filter(b=>!b.extra&&b.jp&&b.ocrScore>=.9)
 const prior=history.map(s=>s.split(' → ')[0])
 for(const b of candidates){
   if(Object.keys(glossary).some(k=>k&&b.jp.includes(k)))continue
   const page=trusted.filter(x=>x!==b).map(x=>x.jp)
   const readings=new Set()
   for(const [prefix,glyph,alt] of b.ocrAlternatives){
     if(!b.jp.startsWith(prefix+glyph))continue
     const line=prefix+alt+b.jp.slice(prefix.length+1)
     // A short echo can repeat a quoted noun. Require independent
     // evidence from both the surrounding lines and the OCR decoder.
     if(!prefix&&similarGlyphs[glyph]===alt&&!Object.hasOwn(glossary,alt)&&
        b.ocrScore>=.9&&!b.catalogHeading&&!b.sound){
       const rest=line.slice(1)
       const echo=/^[.…]*[?？]+$/u.test(rest)&&page.some(s=>s.includes(alt+'を'))&&
         page.some(s=>new RegExp('[「『〝“]'+alt+'[」』〟”]').test(s))
       const subject=/^が[っッ.…]*[一-龯][ぁ-ん]/u.test(rest)&&
         [...page,...prior].some(s=>new RegExp(alt+'[がをでもは]').test(s))
       if(echo||subject)readings.add(line)
     }
     // A lone quoted kana can resemble a kanji. Require a noun slot,
     // a matching reading elsewhere and a visually similar OCR candidate.
     if(similarGlyphs[glyph]===alt&&/の[【「『“〝]$/.test(prefix)&&
        /^[】」』”〟]/.test(line.slice(prefix.length+1))&&!Object.hasOwn(glossary,alt)&&
        [...page,...prior].some(s=>s.includes(alt)))readings.add(line)
     for(const {0:term,index:pos} of line.matchAll(/[一-龯]{2,}/g)){
       if(Object.hasOwn(glossary,term))continue
       if(prefix.length<pos||prefix.length>=pos+term.length)continue
       const original=b.jp.slice(pos,pos+term.length)
       if([...page,...prior].some(s=>s.includes(original)))continue
       const left=line.slice(0,pos),right=line.slice(pos+term.length)
       if(!b.catalogHeading&&b.ocrScore>=.9&&/^[一-龯]{2,4}$/u.test(original)&&
          !/[ァ-ヶ「『【]$/u.test(left)&&!Object.keys(glossary).some(k=>k&&term.includes(k))&&
          supportedCompound(original,term,right))readings.add(line)
       const titled=/[【「『“〝]$/.test(left)&&/^[】」』”〟]/.test(right)
       const repeated=left.length>=2&&page.filter(s=>s.includes(left.slice(-2)+term)).length>=2
       if(repeated||titled&&[...page,...prior].some(s=>s.includes(left.at(-1)+term+right[0])))readings.add(line)
     }
   }
   if(readings.size===1){b.rawOCR??=b.jp;b.jp=[...readings][0]}
 }
}
// A single detector box split vertically can separate the complement
// from its verb. Join before translation so it is lettered only once.
export function joinComplements(blocks,dict={}){
 // Spaced vertical lettering can be split into one box per syllable.
 // Reassemble only a complete column from a single detector region.
 const glyph=b=>b&&Number.isInteger(b.origin)&&/^[ァ-ヶー]$/.test(b.jp)&&b.ocrScore>=.9&&
   !b.extra&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.literal&&!b.truncated&&!b.sound
 for(let i=0;i<blocks.length;i++){
   const first=blocks[i]
   if(!glyph(first))continue
   let j=i+1
   for(;j<blocks.length;j++){
     const a=blocks[j-1],b=blocks[j]
     if(!glyph(b)||b.origin!==first.origin||a.panel!==b.panel||a.speaker!==b.speaker)break
     const gap=b.y-a.y-a.h,w=Math.max(a.w,b.w)
     if(gap<0||gap>w*.6||Math.abs(first.x+first.w/2-b.x-b.w/2)>w*.28)break
   }
   if(j-i<3)continue
   const column=blocks.slice(i,j)
   if(new Set(column.map(b=>b.jp)).size<2)continue
   const left=Math.min(...column.map(b=>b.x)),last=column.at(-1)
   first.w=Math.max(...column.map(b=>b.x+b.w))-left
   first.x=left
   first.h=last.y+last.h-first.y
   first.jp=column.map(b=>b.jp).join('')
   first.ocrScore=Math.min(...column.map(b=>b.ocrScore))
   delete first.ocrAlternatives
   blocks.splice(i+1,column.length-1)
 }
 // A small kana may leave a gap large enough to trigger the detector's
 // vertical split. Require a common source box and one aligned column.
 for(let i=1;i<blocks.length;i++){
   const a=blocks[i-1],b=blocks[i]
   if(!Number.isInteger(a.origin)||a.origin!==b.origin||!a.jp||!b.jp)continue
   if(!(/^[っッゃゅょャュョ]$/.test(b.jp)&&/[ぁ-龯ー]$/.test(a.jp)||
      /[ぁ-龯ー][っッゃゅょャュョ]$/.test(a.jp)&&/^[ぁ-んァ-ヶー!?！？]+$/.test(b.jp)))continue
   if([a,b].some(x=>x.extra||x.corrected||x.approved||x.sourceEdited||x.literal||x.truncated||!(x.ocrScore>=.9)))continue
   const gap=b.y-a.y-a.h,w=Math.max(a.w,b.w)
   if(gap<0||gap>w*.6||Math.abs(a.x+a.w/2-b.x-b.w/2)>w*.28||a.panel!==b.panel||a.speaker!==b.speaker)continue
   if(Object.keys(dict).some(k=>k&&(a.jp+b.jp).includes(k)))continue
   a.jp+=b.jp
   a.w=Math.max(a.x+a.w,b.x+b.w)-Math.min(a.x,b.x)
   a.x=Math.min(a.x,b.x)
   a.h=b.y+b.h-a.y
   a.ocrScore=Math.min(a.ocrScore,b.ocrScore)
   delete a.ocrAlternatives
   blocks.splice(i--,1)
 }
 for(let i=1;i<blocks.length;i++){
   const a=blocks[i-1],b=blocks[i]
   if(!a.h||!a.jp||!b.jp||a.y!==b.y||a.h!==b.h||b.x+b.w!==a.x||a.origin!==b.origin)continue
   const sameBox=Number.isInteger(a.origin)
   if(a.h<(sameBox?1.25:2)*(a.w+b.w))continue
   // A negative polarity adverb requires the negative verb in the
   // next column. Require one source and a reliable reading of both.
   const negative=sameBox&&a.ocrScore>=.95&&/[はがをに](?:あまり|全く|決して|ほとんど|めったに)$/u.test(a.jp)&&
     /^[一-龯][ぁ-ん]{0,6}(?:ない|ません)[。！!]*$/u.test(b.jp)
   if([a,b].some(x=>x.extra||x.corrected||x.approved||x.sourceEdited||x.literal||x.truncated||!(x.ocrScore>=(negative?.89:.9))))continue
   if(a.panel!==b.panel||a.speaker!==b.speaker||a.confidence!==b.confidence)continue
   if(/^(?:「.*」|『.*』|“.*”)$/u.test(b.jp))continue
   // The column splitter can separate a subject from its predicate.
   // Preserve the actor and object when a clause clearly continues.
   const dependent=/[一-龯ぁ-んァ-ヺー】」](?:に|が|を|は|こそ|ので|のに|ながら)$/.test(a.jp)&&
     /^[一-龯ぁ-んァ-ヺー“「【]/.test(b.jp)&&/[ぁ-ん]/.test(b.jp)
   const copula=/[一-龯ァ-ヺー]$/.test(a.jp)&&/^(?:だっ|です|でし|では|じゃ)/.test(b.jp)
   // A short adverbial く form and its adjective can occupy adjacent
   // columns of one balloon. A standalone modifier loses its predicate.
   const modifier=sameBox&&/^[ぁ-ん一-龯]{2,5}く$/u.test(a.jp)&&/^[一-龯]{1,2}[ぁ-ん]{0,4}い[！!。…]*$/u.test(b.jp)
   // The honorific auxiliary belongs to the preceding verb.
   const auxiliary=sameBox&&/(?:お[ぁ-ん]{2,}|[てで])$/u.test(a.jp)&&
     /^くださ(?:った|って|い|る|れ|ら|います)/u.test(b.jp)
   if(!dependent&&!copula&&!modifier&&!negative&&!auxiliary)continue
   if(Object.keys(dict).some(k=>k&&(a.jp+b.jp).includes(k)))continue
   a.jp+=b.jp
   delete a.ocrAlternatives
   a.x=b.x
   a.w+=b.w
   a.ocrScore=Math.min(a.ocrScore,b.ocrScore)
   a.confidence=Math.min(a.confidence,b.confidence)
   blocks.splice(i--,1)
 }
}

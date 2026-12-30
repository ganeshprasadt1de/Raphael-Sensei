import {fullName,properReading} from './surnames.mjs'
// Keep the original text for the model unless a complete kana name has
// a single dictionary split and occurs inside a Japanese sentence.
export function mangaReading(source,dict={}){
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
     // A lone quoted kana can resemble a kanji. Require a noun slot,
     // a matching reading elsewhere and a visually similar OCR candidate.
     if(similarGlyphs[glyph]===alt&&/の[【「『“〝]$/.test(prefix)&&
        /^[】」』”〟]/.test(line.slice(prefix.length+1))&&!Object.hasOwn(glossary,alt)&&
        [...page,...prior].some(s=>s.includes(alt)))readings.add(line)
     for(const [term] of line.matchAll(/[一-龯]{2,}/g)){
       if(Object.hasOwn(glossary,term))continue
       const pos=line.indexOf(term)
       if(prefix.length<pos||prefix.length>=pos+term.length)continue
       const original=b.jp.slice(pos,pos+term.length)
       if([...page,...prior].some(s=>s.includes(original)))continue
       const left=line.slice(0,pos),right=line.slice(pos+term.length)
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
 for(let i=1;i<blocks.length;i++){
   const a=blocks[i-1],b=blocks[i]
   if(!a.h||!a.jp||!b.jp||a.y!==b.y||a.h!==b.h||b.x+b.w!==a.x||a.h<2*(a.w+b.w))continue
   if([a,b].some(x=>x.extra||x.corrected||x.approved||x.sourceEdited||x.literal||x.truncated||!(x.ocrScore>=.9)))continue
   if(a.panel!==b.panel||a.speaker!==b.speaker||a.confidence!==b.confidence)continue
   // The column splitter can separate a subject from its predicate.
   // Preserve the actor and object when a clause clearly continues.
   const dependent=/[一-龯ぁ-んァ-ヺー】」](?:に|が|を|は)$/.test(a.jp)&&
     /^[一-龯ぁ-んァ-ヺー“「【]/.test(b.jp)&&/[ぁ-ん]/.test(b.jp)
   const copula=/[一-龯ァ-ヺー]$/.test(a.jp)&&/^(?:だっ|です|でし|では|じゃ)/.test(b.jp)
   if(!dependent&&!copula)continue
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

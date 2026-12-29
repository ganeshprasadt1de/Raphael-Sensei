// Keep contradictory model names out of later prompts. A speaker may refer
// to themself in the third person, so retain the suggestion for inspection.
export function checkAttribution(blocks,scene,known){
 if(scene?.summary&&blocks.some(b=>{
   if(!b.independent||!b.proposal||b.proposal===b.en)return false
   const old=b.proposal.match(/\b[a-z]+ (?:him|her|it)\b/i)?.[0].toLowerCase()
   return old&&!b.en.toLowerCase().includes(old)&&scene.summary.toLowerCase().includes(old)
 })){
   scene.unverifiedSummary=scene.summary;scene.summary=''
 }
 if(!scene?.cast?.length)return
 // A response to an explicit question or group command contradicts a
 // repeated speaker. Preserve the alternatives without teaching the next page
 // a guessed name. Keep confirmed names intact.
 const dialogue=blocks.filter(b=>b.on&&!b.extra&&b.jp)
 for(const [i,b] of dialogue.entries()){
   const prev=dialogue[i-1]
   if(!prev||!b.speaker||b.speaker!==prev.speaker||!/^(?:はい|いいえ|いや[、!！]|うん[、!！])/.test(b.jp))continue
   const question=/[?？]\s*$/.test(prev.en)&&/(?:か|[?？])[?？。!！]*$/.test(prev.jp)
   const command=/(?:みんな|皆|全員|お前ら|諸君)/.test(prev.jp)&&/(?:くれ|なさい|ください|しろ|せよ)[!！。]*$/.test(prev.jp)
   if(!question&&!command)continue
   for(const line of question?[prev,b]:[b]){
     if(known.has(line.index)||line.corrected)continue
     line.speakerSuggestion=line.speaker;delete line.speaker
     line.flags.push('Conflicting speaker turns')
   }
   if(/\b(?:says|shouts|replies|answers|responds|yells)\b.{0,30}\b(?:yes|no|okay|sure)\b/i.test(scene.summary)){
     scene.unverifiedSummary=scene.summary;scene.summary=''
   }
 }
 const rejected=new Set()
 for(const b of blocks){
   const name=b.speaker
   if(!name||known.has(b.index)||b.corrected||!/^[A-Z][a-z]{2,}(?: [A-Z][a-z]{2,})?$/.test(name))continue
   // A quoted opponent of a fight is the object, even if the reviewer
   // uses their title as a cast label for the whole page.
   if(/(?:との戦い|と戦|と闘|の相手を|を倒)/.test(b.jp)&&
      new RegExp('\\b(?:fight|defeat|battle|take on|face) (?:this |that |the )?[“"‘]'+name+'[.!?…]?[”"’]','i').test(b.en))rejected.add(name)
   // A translated title can precede the name of a third person subject.
   // Require the Japanese topic marker and an English past tense predicate.
   if(/^[一-龯]{1,6}[ァ-ヶー・]{2,}(?:は|が)/.test(b.jp)&&
      new RegExp('^(?:The )?(?:[A-Z][a-z]+ ){1,3}'+name+' (?:[a-z]+ed|was|had|has|is|did|went|took|made|said|won|lost)\\b').test(b.en))rejected.add(name)
   const ref=new RegExp('(?:\\b(?:on|against|from|defeat|save|kill|rescue|help|ask|tell|find|meet|thank|protect|fight|called)\\s+|^)(?:Mr\\.? |Ms\\.? )?'+name+'(?=\\b)','i')
   if(ref.test(b.en)&&!new RegExp('^'+name+' (?:here|speaking|reporting)\\b','i').test(b.en))rejected.add(name)
 }
 if(!rejected.size)return
 for(const b of blocks){
   if(!rejected.has(b.speaker)||known.has(b.index)||b.corrected)continue
   b.speakerSuggestion=b.speaker;delete b.speaker
   b.flags.push('Speaker name also used for another person')
 }
 scene.uncertainNames=[...rejected]
 scene.cast=scene.cast.filter(([name])=>!rejected.has(name))
 scene.links=scene.links.filter(([a,,b])=>!rejected.has(a)&&!rejected.has(b))
 if([...rejected].some(name=>scene.summary?.includes(name))){
   scene.unverifiedSummary=scene.summary
   scene.summary=''
 }
}

// A reviewer can invent a hair colour on a monochrome page. Keep those
// descriptions as proposals, separate from the identities used for history.
export function checkAppearance(page,blocks,scene,known){
 const colour=/\b(?:blonde?|red|blue|pink|purple|green|brown|golden|orange|violet|yellow)(?:(?:-| )hair(?:ed)?| (?:boy|girl|woman|man|lady|knight|youth|character|child|female|male))\b/i
 const descriptions=new Set(scene?.cast?.filter(([name])=>colour.test(name)).map(([name])=>name))
 if(!descriptions.size)return
 const ctx=page.getContext('2d')
 for(let j=1;j<=7;j++){
   const pixels=ctx.getImageData(0,Math.floor(j*page.height/8),page.width,1).data
   let count=0
   for(let i=0;i<pixels.length;i+=16){
     const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
     if(Math.max(r,g,b)-Math.min(r,g,b)>28&&++count>=6)return
   }
 }
 for(const b of blocks){
   if(!descriptions.has(b.speaker)||known.has(b.index)||b.approved||b.corrected||b.sourceEdited)continue
   b.speakerSuggestion=b.speaker
   delete b.speaker
   if(b.person?.speech<.28&&!b.person.introduction){
     b.regionSuggestion=b.person
     delete b.person
     delete b.speakerId
   }
   if(!b.flags.includes('Check speaker'))b.flags.push('Check speaker')
 }
 scene.unverifiedCast=scene.cast.filter(([name])=>descriptions.has(name))
 scene.cast=scene.cast.filter(([name])=>!descriptions.has(name))
 scene.links=scene.links.filter(([a,,b])=>!descriptions.has(a)&&!descriptions.has(b))
 if(colour.test(scene.summary)){
   scene.unverifiedSummary=scene.summary
   scene.summary=''
 }
}

import fs from 'node:fs'
import {roman} from './roman.mjs'
import {introductionReading,givenReadings,properReading} from './surnames.mjs'
import adjectives from './adjectives.json' with {type:'json'}
import {hints,phoneticReply,countedObject,counterReferent,sceneQuestion} from './dictionary.mjs'
import {mangaReading,alignReadings,nameCall} from './lexicon.mjs'
import {gpuWait} from './gpu-usage.mjs'
import {gpuRoom,gpuStats,nvidiaMemory} from './hardware.mjs';
import path from 'node:path';
import os from 'node:os';
import {getLlama,LlamaCompletion,LlamaLogLevel} from 'node-llama-cpp';
export const MODELS={fast:'Index-Translate-2B.Q5_K_M.gguf',quality:'Index-Translate-9B.Q4_K_M.gguf'};
// The text model and the artwork pipeline are independent. Reserve room
// for OCR, the context and device buffers within the configured GPU budget.
export function draftProfile(opts,prefetch,hardware,dir,assets){
  if(opts.profile!=='fast'||!prefetch||opts.gpuLayers!=='auto'||
     !(hardware.freeWithinTargetMiB>=8192))return opts.profile
  const weights=fs.statSync(path.join(dir,MODELS.quality),{throwIfNoEntry:false})
  return weights?.isFile()&&weights.size===assets[MODELS.quality].size?'quality':'fast'
}
export const japanese=s=>/[\u3040-\u30ff\u3400-\u9fff\uff65-\uff9f]/.test(s);
export const safe=t=>String(t).replaceAll('<|','＜|').replaceAll('|>','|＞').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').trim();
function normalizeLabels(text,source) {
  text=text.replace(/】(?=[a-zA-Z])/g,'】 ').replace(/([a-zA-Z])【/g,'$1 【')
  const count=source.match(/【[^【】]+】|\[[^\[\]]+\]/gu)?.length;
  if(!count)return text;
  const labels=/\[([a-zA-Z][a-zA-Z' -]{1,60})\]/g;
  return text.match(labels)?.length<=count?text.replace(labels,'“$1”'):text;
}
// A stretched pause copied between English words is punctuation.
// Never strip a vowel mark from a Japanese word or an untranslated name.
export function dialoguePunctuation(text,block){
  // Two vertical pause dots can read as a colon. Require the same
  // terminal emphasis in the source and draft before changing it.
  if(block&&block.h>block.w&&!block.sourceEdited&&!block.corrected&&!block.approved&&
     /[ぁ-龯ー][:：][!！?？]+$/u.test(block.jp))
    text=text.replace(/([a-z])[:：](?=[!?]+$)/iu,'$1…')
  return text.replace(/([a-z])(?:ー|ｰ){2,}\s*(?=[a-z])/gi,'$1… ')
}
// Decode numbered headings as two fields in the same request. Quoted
// subtitles otherwise disappear when the model finishes after the number.
function headingFields(b){
 if(!(b.w>b.h)||b.catalogHeading||b.sourceEdited||b.corrected)return
 const m=b.jp.match(/^(第[0-9０-９]+(?:[.．][0-9０-９]+)?[話章])\s*(?:「([^「」『』]+)」|『([^「」『』]+)』)$/u)
 if(m)return [m[1],m[2]||m[3]]
}
export function parseResult(raw,count) {
  const clean=raw.replace(/<think>[\s\S]*?<\/think>/gi,'').trim();
  const left=clean.indexOf('['),right=clean.lastIndexOf(']');
  if(left<0||right<=left)return null;
  try{
    const v=JSON.parse(clean.slice(left,right+1));
    if(!Array.isArray(v)||v.length!==count||!v.every(t=>typeof t==='string'&&t.trim()&&t.length<800))return null;
    return v.map(t=>t.replace(/\s+/g,' ').trim());
  }catch{return null;}
}
export async function backend(pref='auto',memoryPercent=75) {
  // The fitContext solver reserves another half of the padding. Keep the
  // full device reserve in the cap and avoid charging it twice during fit.
  const opts={vramPadding:total=>Math.ceil(total*(100-memoryPercent)/150),build:'never',progressLogs:false,logLevel:LlamaLogLevel.error};
  for(let mode of (pref==='cpu'?[false]:pref==='auto'?['auto',false]:pref==='cuda'?['cuda','vulkan',false]:[pref,false])){
    try{return await getLlama({...opts,gpu:mode});}
    catch(e){if(!mode)throw e;console.warn('GPU backend unavailable, trying CPU. '+e.message.slice(0,200));}
  }
}
export function delayedComparison(a,b){
 if(!a||!b||[a,b].some(t=>t.corrected||t.approved||t.sourceEdited||!(t.ocrScore>=.88)))return false
 if(a.order!=null&&b.order!==a.order+1)return false
 return /^(?:なんや|なんだ|あれ)?(?:あんた|お前|あなた|君)(?:は)?(?:そっくり|似ている|似てる|似ています)(?:です|でんな)?(?:ね|な)?[。!！]*$/.test(a.jp)&&
   /[一-龯ァ-ヺー]{2,}に(?:な[あぁ]*|ね)[。!！]*$/.test(b.jp)
}
// Move an inclusive numeric bound before the measured quantity in
// Japanese. Keep the counter, the value and the original OCR intact.
export function measuredBound(b,glossary={},context=[]){
 const s=b.jp
 if(!/以[上下]/u.test(s)||b.approved||b.corrected||b.sourceEdited||b.truncated||
    b.catalogHeading||!(b.ocrScore>=.9)||Object.keys(glossary).some(k=>k&&s.includes(k)))return s
 const m=s.match(/(^|[はがをにでとて、。！？!?\s])([0-9０-９]+[一-龯%％])以([上下])(?!以|[の未]|で(?:は|も)?な)/u)
 if(!m||/[0-9０-９]/u.test(s.replace(m[0],'')))return s
 const bounded=s.replace(m[0],m[1]+(m[3]==='上'?'少なくとも':'多くとも')+m[2])
 // An animate count with inanimate ある can count the owners of
 // the evidence. Require an explicit class in the preceding dialogue.
 const part=bounded.match(/^([一-龯]{2,6})は((?:[一-龯]{2,4}(?:あわせて|合わせて))?(?:少なくとも|多くとも)[0-9０-９]+([一-龯]))ある((?:な|ぞ|ね)?[。.！!…]*)$/u)
 if(!part)return bounded
 const owner=counterReferent(part[3],context)
 if(!owner||part[1].includes(owner)||Object.hasOwn(glossary,owner))return bounded
 return part[1]+'は'+part[2]+'の'+owner+'のものだ'+part[4]
}
// A known addressee may precede an unpunctuated adjective clause.
// Require a full katakana token and an independent subject and predicate.
export function addressTerms(lines,names){
 const terms={}
 if(!names)return terms
 for(const b of lines){
   if(b.extra||b.approved||b.corrected||b.sourceEdited||b.truncated||b.catalogHeading||!(b.ocrScore>=.94))continue
   const key=b.jp?.match(/^([ァ-ヶ][ァ-ヶー]{2,})(?=[一-龯]{1,2}[ぁ-ん]{0,4}い[一-龯]{1,6}が(?:ある|いる))/u)?.[1]
   if(key&&/^[A-Z][a-zāīōūē]{2,}$/u.test(names[key]))terms[key]=names[key]
 }
 return terms
}
// Resolve omitted arguments on the whole page, before removing names
// or dividing dialogue into calls. These readings never replace OCR.
export function participantReadings(lines,glossary={},history=[]){
 const result=new Map()
 const clear=b=>b?.ocrScore>=.95&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.truncated&&!b.extra&&!b.catalogHeading
 const known=k=>properReading(k)||/^[A-Z][a-z]+$/.test(glossary[k]||'')
 const recent=history.slice(-5).map(s=>s.split(' → ').at(-2)||'')
 for(const [i,b] of lines.entries()){
   if(!clear(b))continue
   const text=b.jp
   if(!text||Object.keys(glossary).some(k=>k&&text.includes(k)&&!known(k)))continue
   const call=lines[i-2],reply=lines[i-1]
   if(clear(call)&&clear(reply)&&/^[一-龯]{2,4}$/.test(call.jp)&&properReading(call.jp)&&
      [call,reply].every(x=>x.speaker===b.speaker&&x.speakerId===b.speakerId)&&
      /^(?:もう|それで|それだけで)(?:いい|良い|十分|大丈夫)(?:だ|よ|だよ)?[。.！!…]*$/u.test(reply.jp)&&
      text.startsWith(call.jp+'は')&&/[ただ]よ[。.！!…]*$/u.test(text))
     result.set(b,call.jp+'、あなた'+text.slice(call.jp.length))
   // A previous apology names the affected person. Require the same
   // beneficiary in a second, independent utterance on this page.
   if(i<3&&/^(私|僕|俺)が(?:ちゃんと|もっと|うまく|しっかり)?(?:治し|助け|救っ|守っ)てあげ/u.test(text)){
     const beneficiaries=new Set(lines.filter(clear).map(t=>t.jp?.match(/^([一-龯]{2,4})の(?:分も|ために)/u)?.[1]).filter(Boolean))
     if(beneficiaries.size!==1)continue
     const [key]=beneficiaries
     if(known(key)&&recent.some((s,j)=>j>0&&/ごめん|すまな|申し訳/u.test(recent[j-1])&&
       s.startsWith(key)&&/^(?:くん|さん|ちゃん|君|殿|様)[.…!！]*$/u.test(s.slice(key.length))))
       result.set(b,text.replace('が','が'+key+'を'))
   }
 }
 return result
}
export function standardDialogue(lines,glossary={}){
 const text=lines.map((b,i)=>measuredBound(b,glossary,/以[上下]ある/u.test(b.jp)?lines.slice(Math.max(0,i-3),i):[]))
 for(const [i,b] of lines.entries()){
   // A conditional introducing a request is easily mistaken for a name
   // when the lettering places it in its own bubble.
   const next=lines[i+1]
   if(b.ocrScore>=.9&&!b.corrected&&!b.approved&&!b.truncated&&!b.sourceEdited&&!b.catalogHeading&&
      !Object.keys(glossary).some(k=>k&&text[i].includes(k)&&!text[i].startsWith(k))){
     // Reconnect a verb to its auxiliary after an emphatic glottal stop.
     // Keep a pause between complete clauses and preserve final punctuation.
     text[i]=text[i].replace(/([一-龯][ぁ-ん]*[いきぎしちにびみりえけげせてねべめれ])ッ[.…]+やがれッ?(?=[!！])/gu,'$1やがれ')
       .replace(/([一-龯]が)ッ[.…]+([入帰走切知作乗取減残変分通])んね[ェえぇ](?=[.…!！ッ]|$)/gu,'$1$2らない')
     // In a first person objection, the speaker is the recipient of
     // help and the subject of the refusal that follows.
     const objection=text[i].match(/^([一-龯]{2,4})(?:くん|さん|ちゃん|君|殿|様)は(私|僕|俺)を((?:庇っ|かばっ|守っ|助け|救っ|支え)たの)[!！]((?:置い|捨て|見捨て|裏切っ|忘れ|残し)て)なんて(いけない|できない)([!！]+)$/u)
     if(objection){
       const [,person,self,action,verb,end,punct]=objection
       text[i]=person+'は'+self+'を'+action+'！'+self+'は'+person+'を'+verb+'なんて'+end+punct
     }
   }
   // An ellipsis between a subject and an affirmative predicate is a
   // pause, not an unfinished clause. Preserve the final hesitation.
   if(b.ocrScore>=.95&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.truncated&&!b.catalogHeading&&
      !Object.keys(glossary).some(k=>k&&text[i].includes(k)))
     text[i]=text[i].replace(/^([一-龯]{1,4}が)(?:\.{3,}|…+)([一-龯][ぁ-ん]{0,4}[くぐすつむぶるう])(?=[.…]+$)/u,'$1$2')
   // In a pledge the beneficiary is a person. Keep literal shares for
   // objects, quantities and ordinary statements about dividing things.
   if(b.ocrScore>=.95&&!b.sourceEdited&&!b.corrected&&!b.approved&&!b.truncated&&!b.catalogHeading){
     const vow=text[i].match(/^([一-龯]{2,4})の分も(?:絶対に?|必ず|きっと)(?:勝とう|頑張ろう|がんばろう|成功しよう|戦おう|生き(?:残ろう|よう|抜こう|抜いて(?:行|い)こう))[!！。…]*$/u)
     if(vow&&(properReading(vow[1])||/^[A-Z][a-z]+$/.test(glossary[vow[1]]||''))&&
        !Object.keys(glossary).some(k=>k&&k!==vow[1]&&text[i].includes(k)))
       text[i]=text[i].replace('の分も','のためにも'+
         (i&&/あなたは/.test(text[i-1])&&lines[i-1].speaker===b.speaker&&
           lines[i-1].speakerId===b.speakerId?'一緒に':''))
   }
   if(next&&text[i]==='なら'&&!Object.hasOwn(glossary,text[i])&&
      [b,next].every(t=>t.ocrScore>=.9&&!t.corrected&&!t.approved&&!t.sourceEdited&&!t.truncated&&!t.catalogHeading&&!t.extra)&&
      b.speaker===next.speaker&&b.speakerId===next.speakerId&&
      /[をに].+[てで](?:ください|くれ)?[!！。]*$/u.test(next.jp))text[i]='それなら'
   if(b.ocrScore>=.9&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.truncated&&
      /^[ぁ-んァ-ヶ]{1,3}・{3,}[?？!！]+$/u.test(text[i]))text[i]=text[i].replace(/・{3,}/u,'…')
   // Expand an emphatic negative after a measured quantity. Keep the
   // counter and verb stem, including the distinction from a potential.
   if(b.ocrScore>=.95&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.truncated&&!b.catalogHeading&&
      /ね[ぇえ]わ/u.test(text[i])&&!Object.keys(glossary).some(k=>k&&text[i].includes(k)))
     text[i]=text[i].replace(/([0-9０-９一二三四五六七八九十百千万]+[一-龯]{1,2}も[一-龯ぁ-ん]*[わかがさたなばまら])ね[ぇえ]わ(?=[!！。…]*$)/u,'$1ないんだ')
   if(!/^[ァ-ヶ]/u.test(b.jp))continue
   const key=Object.keys(addressTerms([b],glossary))[0]
   if(key)text[i]=key+'、'+text[i].slice(key.length)
 }
 const regional=text.some(s=>/ワイ(?:等|ら|が|は|の|も|を)|でんな|まへん|やねん|せやな/.test(s))
 if(!regional&&!text.some(s=>/あ[～~〜ー]+し(?:ら|達|たち)|の(?:思い|想い|気持ち|言葉|伝言)[はを]伝え|を任されてい|^はい(?:なん|何)/.test(s)))return text
 for(const [i,b] of lines.entries()){
   if(b.corrected||b.approved||b.sourceEdited||!(b.ocrScore>=.88))continue
   // Casual contractions can run directly into a katakana noun in vertical OCR.
   text[i]=text[i].replace(/(^|[、。!！?？\s]|ウケる|マジで)あ[～~〜ー]+し(?:ら|達|たち)(?=[はがのもをでにとァ-ヺ一-龯])/g,
       (_,prefix,offset,line)=>prefix+'私たち'+(/^[ァ-ヺ一-龯]/.test(line.slice(offset+_.length))?'は':''))
     .replace(/^ウケる(?=私たち)/,'笑えるね！')
   // Separate an acknowledgement from the question that follows it.
   text[i]=text[i].replace(/^はい(?:なん|何)(?=ですか|でしょう|の用)/,'はい、何')
   // With a job title, the passive marks an appointment to the role.
   text[i]=text[i].replace(/(指揮官|責任者|代表|隊長|部長|団長|委員長|監督|主将|リーダー)を任されてい(?=[るて])/g,'$1に任命されてい')
   // Resolve the omitted noun in a contrast between two people's messages.
   text[i]=text[i].replace(/((?:さん|様|君|くん|ちゃん|殿)の)(思い|想い|気持ち|言葉|伝言)[はを]伝えた(が|けど|けれど)(俺|僕|私)の分が残っている/g,
     (_,owner,noun,but,me)=>/^(思い|想い|気持ち)$/.test(noun)
       ?owner.slice(0,-1)+'がどう思っているかはもう伝えた'+but+'、'+me+'がどう思っているかはまだ伝えていない'
       :owner+noun+'を伝えた'+but+'、'+me+'自身の'+noun+'はまだ伝えていない')
   if(!regional)continue
   text[i]=text[i].replace(/ワイ(?:等|ら)(?=[がはのもを])/g,'俺たち').replace(/ワイ(?=[がはのもを])/g,'俺')
     .replace(/がちゃいます(?:なあ?|ねえ?)(?=[一-龯ァ-ヺー]|$)/g,'が違いますね、')
     .replace(/([」』〟”])いう(?=[一-龯ァ-ヺ])/g,'$1という')
     .replace(/([ァ-ヺー])いうて$/,'$1といいます').replace(/でんな$/,'ですね')
     .replace(/おりますねん$/,'おります').replace(/てええで$/,'ていいよ')
   // Plural introductions describe the people doing the work.
   if(/^(?:俺たち|私たち|僕たち|我々)は/.test(text[i]))
     text[i]=text[i].replace(/何でも屋(?=です|だ|でござ)/,'どんな仕事も引き受ける仲間')
   // A delayed comparison target belongs to the preceding predicate.
   if(delayedComparison(lines[i-1],b)){
     text[i-1]='あなたはそっくりです…'
     text[i]=text[i].replace(/に(?:な[あぁ]*|ね)[。!！]*$/,'にあなたは似ています')
   }
 }
 return text
}


// A quoted clause ending in the particle と can span two adjacent
// lobes. Translate one question, then distribute its words in order.
// Keep independent speakers, panels and edited regions separate.
export function questionPair(group,blocks){
 return group.findIndex((a,i)=>{
   const b=group[i+1]
   if(!b||blocks[blocks.indexOf(a)+1]!==b||a.speaker!==b.speaker||a.panel!==b.panel)return false
   if([a,b].some(r=>r.catalogHeading||r.sourceEdited||r.corrected||r.approved||r.truncated||!(r.h>r.w)))return false
   // Columns cut from one box can split a topic from its question.
   // Keep the topic attached so the reviewer cannot supply the question twice.
   if(a.origin!=null&&a.origin===b.origin&&b.x+b.w===a.x&&b.y===a.y&&b.h===a.h&&
      a.ocrScore>=.89&&b.ocrScore>=.9&&/^[^。！？!?]{3,}(?:って(?:いう)?の|というの)は$/u.test(a.jp)&&
      /^(?:何|誰|ど[うこちれんな]|いつ|なぜ)[^。！？!?]+[?？]$/u.test(b.jp))return true
   if(!(a.ocrScore>=.9&&b.ocrScore>=.9))return false
   const gap=b.y-a.y-a.h
   return gap>=0&&gap<Math.min(a.h,b.h)*.6&&Math.abs(a.x-b.x)<=Math.max(a.w,b.w)&&
     /^[^。！？!?]{5,}[うくぐすつぬぶむるた]と$/.test(a.jp)&&/^[一-龯][ぁ-ん]{2,9}[?？]$/.test(b.jp)
 })
}
// An object ending in を and its short predicate can be printed in
// separate bubbles. Decode the question once, then split at a word.
export function objectQuestion(items,blocks){
 for(const [i,a] of items.entries()){
   const b=items[i+1]
   if(!b||blocks[blocks.indexOf(a)+1]!==b||a.speaker!==b.speaker||
      a.speakerId!==b.speakerId||a.panel!==b.panel||a.x<=b.x||
      Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)<Math.min(a.h,b.h)/2||
      a.x-b.x-b.w>2*Math.max(a.h,b.h))continue
   if([a,b].some(r=>r.extra||r.corrected||r.sourceEdited||r.approved||r.catalogHeading||
       r.truncated||!(r.h>r.w&&r.ocrScore>=.9)))continue
   if(/^[^。！？!?]{2,}を$/u.test(a.jp)&&/^[一-龯]{1,3}[ぁ-ん]{0,5}[ただ][!！?？]*[?？][!！?？]*$/u.test(b.jp))
     {
       // A past verb with an e-row stem before た is an ichidan form.
       // Keep an omitted agent implicit when the first bubble is a noun phrase.
       const implicit=/^[一-龯々ァ-ヶーの「」『』“”〝〟]{2,}を$/u.test(a.jp)&&
         /^[一-龯]{1,3}[ぁ-ん]{0,3}[えけげせぜてでねへべぺめれ]た[!?！？]+$/u.test(b.jp)
       return [[i,implicit?a.jp.slice(0,-1)+'が'+b.jp.replace(/た(?=[!?！？]+$)/u,'られた'):a.jp+b.jp,implicit]]
     }
 }
 return []
}
// A duration question can be followed by the event it measures in
// inverted order. Keep the two clauses intact during decoding.
export function elapsedClauses(items,blocks){
 const joins=[]
 for(let i=0;i<items.length-1;i++){
   const a=items[i],b=items[i+1]
   if(blocks[blocks.indexOf(a)+1]!==b||a.speaker!==b.speaker||
      [a,b].some(r=>!(r.h>r.w&&r.ocrScore>=.95)||r.approved||r.corrected||r.truncated||r.sourceEdited||r.catalogHeading))continue
   if(/^[.…]*(?:どれ|どの)(?:くらい|ぐらい|ほど)$/u.test(a.jp)&&
      /^(?:時間が|時が)?(?:経|た)っ(?:た|て)[ぁ-ん]*[?？]?$/u.test(b.jp)){
     joins.push([i,a.jp+b.jp])
   }else if(joins.at(-1)?.[0]===i-2&&/^[^。！？!?]+[がは][^。！？!?]+[にへを]$/u.test(a.jp)&&
     /^[一-龯]{1,5}[ぁ-ん]*て$/u.test(b.jp))joins.push([i,a.jp+b.jp+'から'])
 }
 return joins
}
// In a question with the pronoun after the question mark, the pronoun
// supplies the subject. Keep the two bubbles in the same model request.
export function delayedSubject(items,blocks){
 for(let i=0;i<items.length-1;i++){
   const a=items[i],b=items[i+1]
   if(!/^(?:何|どう|どこに|誰と|いつ)[.…]+$/u.test(a.jp)||a.panel!==b.panel||
      a.speakerId!==b.speakerId||a.speaker!==b.speaker||blocks[blocks.indexOf(a)+1]!==b||
      [a,b].some(r=>r.approved||r.sourceEdited||r.corrected||r.truncated||r.catalogHeading||!(r.ocrScore>=.95)))continue
   const m=b.jp.match(/^([一-龯ぁ-ん]{1,7}[ただ](?:んだ|の|んだろう)?)[.…]*[?？](俺|僕|私|あたし|わたし)$/u)
   if(m&&!/[はが]/.test(m[1]))return [[i,m[2]+'は'+a.jp.replace(/[.…]+$/u,'')+m[1]+'？']]
 }
 return []
}
export function splitQuestion(text,a,b){
 const target=text.length*a.jp.length/(a.jp.length+b.jp.length)
 const choices=[...text.matchAll(/\s+/g)].filter(m=>/[a-z]/i.test(text.slice(0,m.index))&&/[a-z]/i.test(text.slice(m.index)))
 const score=m=>Math.abs(m.index-target)-(/[,;:!?]/.test(text[m.index-1])?text.length*.16:0)
 const cut=choices.sort((u,v)=>score(u)-score(v))[0]
 return cut?[text.slice(0,cut.index),text.slice(cut.index).trim()]:null
}

// Supply dictionary readings as hints. Keep the printed source in the prompt.
export function adjectiveReading(text,glossary={},readings){
 if(!text.includes('ぇ'))return text
 const protectedTerms=Object.keys(glossary).filter(Boolean)
 return text.replace(/[ぁ-ん一-龯]+?ぇ/gu,span=>{
   for(let i=0;i<=span.length-3;i++){
     const form=span.slice(i)
     if(!Object.hasOwn(adjectives,form))continue
     if(i&&/[一-龯]/.test(span[i-1])&&/[一-龯]/.test(form[0]))continue
     if(protectedTerms.some(key=>text.includes(key)&&(key.includes(form)||form.includes(key))))return span
     readings?.set(form,adjectives[form])
     return span.slice(0,i)+adjectives[form]
   }
   return span
 })
}
// Contracted te/de + wa before a negative potential verb. Standalone
// sentence particles have the same sound and must stay untouched.
export function contractedNegatives(text,glossary={}){
 if(!text.includes('ねぇ'))return []
 const readings=[]
 for(const [form,join,stem] of text.matchAll(/([ちじ]ゃ)([ぁ-ん一-龯]{0,4}[えけげせぜてでねべめれ])ねぇ(?=$|[んぞよわだかしとっ!?！？.…])/gu)){
   if(Object.keys(glossary).some(k=>k&&text.includes(k)&&(form.includes(k)||k.includes(form))))continue
   readings.push([form,(join==='ちゃ'?'ては':'では')+stem+'ない'])
 }
 return readings
}
// A name may have left the short prompt window between two batches.
// Require a phonetic match in a previous subject or form of address.
export function subjectReadings(texts,previous,glossary){
 const hints=[]
 if(!previous?.length)return hints
 const tokens=new Set(texts.flatMap(s=>s.match(/[ァ-ヶ][ァ-ヶー]{2,}(?=は|が)/g)||[]))
 for(const token of tokens){
   if(Object.keys(glossary).some(k=>k&&(k.includes(token)||token.includes(k))))continue
   const kana=token.replaceAll('ー','').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
   const spelling=roman(kana)
   if(!spelling||spelling.length<3)continue
   const candidates=new Set()
   for(const line of previous){
     const parts=line.split(' → ')
     if(parts.length<2||!parts.at(-2).match(/[ァ-ヶ][ァ-ヶー]{2,}(?=は|が|くん|さん|様|ちゃん)/g)?.includes(token))continue
     for(const name of parts.at(-1).match(/(?<!\p{L})[A-Z][a-zāēīōū]+(?!\p{L})/gu)||[]){
       const latin=name.normalize('NFD').replaceAll('\u0304','')
       if(latin===spelling||latin+'u'===spelling&&/[āēīōū]/.test(name))candidates.add(name)
     }
   }
   if(candidates.size===1)hints.push(token+' = '+[...candidates][0])
 }
 return hints
}
// A reply can repeat two parts of the preceding turn in reverse order.
// Mark the turn boundary for the model without supplying a pronoun.
export function echoReply(first,second,reply){
  if(!reply?.jp||!/(?:…+|\.{2,})か[？?。]*$/u.test(reply.jp))return false
  if(![first,second,reply].every(b=>b?.jp&&b.ocrScore>=.94&&!b.extra&&!b.truncated&&
      !b.corrected&&!b.approved&&!b.sourceEdited&&!b.literal&&!b.catalogHeading&&!/[「」『』]/u.test(b.jp)))return false
  if(reply.speaker&&reply.speaker===second.speaker||first.speaker&&second.speaker&&first.speaker!==second.speaker)return false
  const phrase=reply.jp.replace(/(?:…+|\.{2,})か[？?。]*$/u,'')
  const end=second.jp.replace(/[。！!]+$/u,'')
  for(let n=Math.min(phrase.length-2,end.length);n>=3;n--){
    const start=phrase.slice(0,n)
    if(!end.endsWith(start)||!/[一-龯]/.test(start))continue
    const prior=first.jp.match(/[一-龯]{2,}/g)||[]
    return prior.some(term=>phrase.slice(n).includes(term)&&!end.includes(term))
  }
  return false
}
// Separate the unit of distribution from the amount. Keep both
// counters in the prompt so the model can resolve the subject.
export function separateQuantities(jp,b,glossary,instant=false){
  if(!jp.includes('につき')||!(b.ocrScore>=.9)||b.sourceEdited||b.corrected||b.approved||
     b.truncated||b.catalogHeading||Object.keys(glossary).some(k=>k&&jp.includes(k)))return jp
  if(instant)return countedObject(jp)
  return jp.replace(/([0-9０-９一二三四五六七八九十百千万]+[一-龯]につき)(?=[0-9０-９一二三四五六七八九十百千万]+[一-龯])/gu,'$1、')
}
export function captionInput(jp,b,previous,instant){
  if(!(b.ocrScore>=.89)||b.approved||b.corrected||b.sourceEdited||b.truncated||b.catalogHeading)return jp
  // Distinguish an emphasized topic from a quotation spanning several lines.
  if(!instant)return jp.replace(/^“([一-龯ァ-ヶー]{2,})”(?=[はがも])/u,'「$1」')
  // Recover the plural topic only inside one detector region. Require a
  // quantified group, then an object contrasted with a negative verb.
  if(!Number.isInteger(b.origin)||b.origin!==previous?.origin||b.panel!==previous.panel||
     b.speaker!==previous.speaker||!(previous.ocrScore>=.95)||previous.sourceEdited||
     previous.corrected||previous.approved||previous.truncated||previous.y+previous.h>b.y||
     !/^[一-龯ァ-ヶー]+は(?:あまり|ほとんど|めったに)[一-龯][ぁ-ん]*(?:ない|ません)[。！!]*$/u.test(jp))return jp
  const topic=previous.jp.match(/^([一-龯ァ-ヶー]{2,})は?(?:みんな|皆|全員)[一-龯ァ-ヶー]+が?ある[。！!]*$/u)?.[1]
  return topic&&!jp.startsWith(topic)?topic+'は'+jp:jp
}
// Recover omitted subjects from adjacent speech before translating the group.
// Only copy an explicit listener. Never infer identity from a portrait alone.
export function dialogueSubjects(texts,items,compact=false){
  const out=texts.slice()
  for(let i=0;i+1<texts.length;i++){
    const a=items[i],b=items[i+1]
    if(a.speaker!==b.speaker||[a,b].some(r=>!(r.ocrScore>=.95)||r.sourceEdited||
      r.approved||r.corrected||r.truncated||r.catalogHeading))continue
    const line=texts[i],next=texts[i+1]
    // A spectator's count can omit the actor praised in the next breath.
    // Use the named actor without inferring their gender.
    if(a.speakerId===b.speakerId&&!a.extra&&!b.extra&&
       /^(?:[ぁ-んァ-ヶ]{1,6}[、.…!！]+)?(?:今の|あの|この)[一-龯ぁ-ん0-9０-９]{1,6}で何[匹体人件個本台点枚回][一-龯ぁ-ん]+[ただ][よのかっ]*[.…!?！？]*$/u.test(line)){
      const praise=next.match(/^(?:やっぱり?|さすが|流石)[、.…]*([一-龯]{2,4}?)(?:さん|くん|君)?(?:は|って)?(?:凄|すご|強|すげ|うま|上手)/u)
      if(praise&&properReading(praise[1]))out[i]=line.replace(/で何/u,'で'+praise[1]+'が何')
    }
    // A quoted feeling is repeated with its owner in a causal question.
    const echo=line.match(/^([一-龯ぁ-ん]{2,}い)(?:って|と)思うのは/u)
    if(echo){
      const owner=next.match(/^(?:俺|僕|私|わたし|ぼく)の[一-龯ァ-ヶー]+を[一-龯ぁ-ん]+[ただ]の[もは](おまえ|お前|あなた|あんた|君|きみ)の([一-龯ぁ-ん]+?)(?:って|という)気持ちが[^。!?！？]*から[^。!?！？]*[?？]$/u)
      if(owner&&owner[2]===echo[1]&&!/[はがをの]/u.test(echo[1])){
        out[i]=owner[1]+'が'+line
        // The short prompt omits the explicit role instructions.
        if(compact)out[i+1]=owner[1]+'は'+next
      }
    }
    // A contrast explicitly restates whose preference was just described.
    const topic=next.match(/^(?:それでも|だけど|なのに|しかし)(おまえ|お前|あなた|あんた|君|きみ)は/u)
    if(topic&&/^(?:本当は|本来は|実は)[^はが。!?！？]+たくないと思う[。]?$/u.test(line)&&
       !/(?:俺|僕|私|わたし|ぼく)/u.test(line))out[i]=topic[1]+'は'+line
  }
  return out
}
// A quoted fragment can recall a whole earlier sentence. In that case
// keep the Japanese context without presenting the old answers as examples.
export function instantHistory(previous,texts){
  const lines=previous.map(safe)
  const sources=lines.map(line=>line.split(' → ',1)[0])
  for(const text of texts){
    for(const [,phrase] of text.matchAll(/[〝「『“]([ぁ-んァ-ヶー一-龯]{2,})[〟」』”]/gu)){
      if(sources.some(source=>source.includes(phrase)&&source.replace(/[\p{P}\s]/gu,'')!==phrase))
        return sources.join(' | ').slice(-240)
    }
  }
  return lines.join(' | ').slice(-240)
}
// An exclamation can introduce the topic of an unmarked conditional.
// Pass its source spelling without assigning either action to it.
export function dialogueTopic(texts,items){
  const found=new Set()
  const reliable=b=>b.ocrScore>=.95&&!b.sourceEdited&&!b.corrected&&!b.approved&&!b.truncated&&!b.catalogHeading
  for(const [i,text] of texts.entries()){
    const noun=text.match(/^([一-龯ァ-ヶー]+)だ[!！]+$/u)?.[1]
    if(!noun||!reliable(items[i]))continue
    for(let j=i+1;j<texts.length;j++){
      if(texts[j].startsWith(noun)&&reliable(items[j])&&
        /^[一-龯][ぁ-ん]+[うくぐすつぬぶむる]と[ぁ-龯]/u.test(texts[j].slice(noun.length)))found.add(noun)
    }
  }
  return found.size===1?[...found][0]:undefined
}
export function topicContinuation(todo,last){
  const i=todo.indexOf(last)
  if(i<0)return []
  const lines=[]
  for(const b of todo.slice(i+1,i+3)){
    if(b.catalogHeading||b.truncated||!(b.ocrScore>=.9)||b.extra)break
    lines.push(b.jp)
  }
  return lines
}
function prompt(items,glossary,previous,notes,following,approved,instant,localLines=0,compact=false,roles,todo,last,eventRefs) {
  const reference=eventRefs&&items.map(b=>eventRefs[b.index]).filter(Boolean)
  if(reference?.length===1)previous=reference
  const readings=new Map()
  let countedTopic=false
  const texts=standardDialogue(items,glossary).map((jp,i)=>{
    const b=items[i]
    if(compact)jp=captionInput(jp,b,items[i-1],instant)
    // Keep the negative in a passive condition. A bare contracted
    // conditional can be read as an obligation with the opposite meaning.
    if(compact&&!instant&&b.ocrScore>=.95&&!b.sourceEdited&&!b.corrected&&!b.approved&&
       !b.truncated&&!b.catalogHeading&&!Object.keys(glossary).some(k=>k&&jp.includes(k)))
      jp=jp.replace(/([一-龯ぁ-ん][さかがたなばまら]れ)なきゃいい(?=ん|の|[。…?!！？]|$)/u,'$1ないようにすればいい')
    // Separate a continuing clause from the following question. A missing
    // pause can pull the second caption into the first translation.
    const next=items[i+1]
    if(compact&&!instant&&next&&[b,next].every(r=>r.ocrScore>=.9&&!r.approved&&!r.sourceEdited&&!r.corrected&&!r.truncated)&&
       /^[.…]{1,}[^。!?！？]{10,}[一-龯ぁ-ん][てで]$/u.test(jp)&&/^[^。!?！？]{6,}のか[?？]?$/u.test(next.jp))jp+='、'
    if(compact&&jp.includes('につき')){
      const separated=separateQuantities(jp,b,glossary,instant)
      if(instant&&separated!==jp)countedTopic=true
      jp=separated
    }
    // Separate a trailing conversational particle on short replies. A bare
    // verb + な can be a prohibition, so leave that construction intact.
    if(compact&&i>0&&b.ocrScore>=.9&&!b.sourceEdited&&!b.corrected&&!b.approved&&
       /^[ぁ-ん一-龯]{1,6}[だによ]な$/u.test(jp)&&!Object.keys(glossary).some(k=>k&&jp.includes(k)))
      jp=jp.slice(0,-1)+'、な'
    if(instant&&!b.corrected&&!b.sourceEdited&&!b.approved){
      adjectiveReading(jp,glossary,readings)
      for(const pair of contractedNegatives(jp,glossary))readings.set(...pair)
    }
    // Manga often omits the question mark after a contracted rhetorical
    // ending. Without it the short prompt can reverse adjective polarity.
    const question=instant&&!b.sourceEdited&&!b.corrected&&!b.approved&&
      /いじゃね[ぇえー]か$/u.test(jp)&&!Object.keys(glossary).some(k=>k&&jp.includes(k))
    return safe(mangaReading(jp,glossary)+(question?'？':'')).replace(/([一-龯])[ーｰ]{2,}(?=[!！?？]+$)/u,'$1')
      .replace(/ー{2,}$/,'！').replace(/^[―—](?=\.\.\.)/,'').replace(/^[―—]{2,}(?=[ぁ-龯])/u,'')
      .replace(/[―—]{2,}(?=[!！?？]+$)/u,'').replace(/[―—]{2,}$/u,'…').replace(/\.{3,}/g,'…')
  });
  for(const [i,b] of items.entries())if(b.echoReply)texts[i]='――'+texts[i]
  const terms=Object.entries(glossary).filter(([a])=>texts.some(s=>s.includes(a))).map(([k,v])=>safe(k)+' = '+safe(v)).join(', ');
  const context=hints(texts,glossary)
  const people=[]
  if(roles)for(const [i,b] of items.entries()){
    const role=roles[b.index]
    if(role?.reported)people.push(role.reported.join(' = ')+'（人名，说话者提到的人）')
    if(role?.listener)people.push((i+1)+' 听者：'+role.listener)
  }
  const guidance=context?'漫画术语按语境意译为自然英语。引号内的技能名不是人名。词义参考：'+context:''
  // Keep the instructions stable across pages for prefix reuse.
  if(instant){
    const rules=['日漫日译英。只输出等长JSON字符串数组。按原顺序逐句翻译，简短自然，不合并、不遗漏、不添加。保留语气和标点。']
    if(context)rules.push('漫画用语：'+context)
    const names=subjectReadings(texts,previous,glossary)
    for(const text of texts){
      const reading=/\d/.test(text)&&introductionReading(text,glossary)
      if(reading)names.push(reading)
      else for(const hint of givenReadings(text,glossary))if(!names.includes(hint))names.push(hint)
    }
    if(terms||names.length)rules.push('术语：'+[terms,...names].filter(Boolean).join(', ').slice(0,600))
    // Keep context for short exchanges. On a full group with terminology,
    // prior drafts can displace an answer into a neighbouring bubble.
    const count=(context||countedTopic)&&items.length>=3?Math.min(3,localLines):3
    if(count&&previous?.length)rules.push('前文仅供参考：'+instantHistory(previous.slice(-count),texts))
    if(readings.size)rules.push('注意口语的褒贬语气。'+[...readings].map(pair=>pair.join('=')).join('，'))
    if(people.length)rules.push(people.join('，'))
    return rules.join('\n')+'\n原文：'+JSON.stringify(dialogueSubjects(texts,items,true))
  }
  const topic=dialogueTopic(texts,items)
  const place=compact&&sceneQuestion(items,glossary)
  // The next exchange on this page precedes any preview of the next page.
  if(topic&&compact&&todo)following=topicContinuation(todo,last).concat(following||[])
  const p=[
    '请将以下日语漫画对白翻译成英语，并且严格遵循所有约束要求。','',
    ...topic?['话题：'+topic]:[],
    ...place?['词义参考：'+place]:[],
    '〖源文〗',JSON.stringify(dialogueSubjects(texts,items)),'','〖约束要求〗',
    '1. 〖硬性要求〗保留 JSON 数组格式和原来顺序，必须正好有 '+texts.length+' 个字符串。一句对应一项，不能增减或合并。只翻译字符串内容。',
    '2. 〖注意〗按同一页的上下文理解说话人、省略的主语与称呼。译文简洁、自然，使用英语母语者在漫画里的口语和缩写，保留情绪，不添加信息。'
  ];
  for(const [i,b] of items.entries())if(b.implicitActor)p.push('第'+(i+1)+'项省略施事者，用英语被动语态保留原文的宾语，不要猜测人称。')
  if(guidance)p.push(guidance)
  if(people.length)p.push(people.join('，'))
  if(terms)p.push('3. 〖硬性要求〗人名与术语必须使用以下译法：'+terms.slice(0,600));
  p.push('〖注意〗每个气泡应有合适的英语标点，保留问句和惊叹。使用自然的英语称呼，不要添加日语敬称。');
  const speakers=items.map((b,i)=>b.speaker?String(i+1)+' '+safe(b.speaker):'').filter(Boolean);
  if(speakers.length)p.push('已知的说话人：'+speakers.join(', '));
  if(notes)p.push('故事设定，仅供参考：'+safe(notes));
  if(previous?.length)p.push('前文及译文，仅供参考，不要输出：'+previous.map(safe).join(' | ').slice(-860));
  if(following?.length)p.push('下文，仅供参考，不要输出：'+following.map(safe).join(' | ').slice(0,260));
  if(approved?.length)p.push('本页已校对的内容，仅供参考，不要输出：'+approved.map(safe).join(' | ').slice(0,400));
  return p.join('\n')+'\n\n只输出译文，不要有任何额外说明。';
}
export function chooseSpelling(old,options){
 if(options.length!==2)return
 const fold=s=>s.toLowerCase().replace(/r/g,'l').replace(/([a-z])\1+/g,'$1').replace(/[eou]$/,'')
 if(options.some(t=>fold(t)!==fold(old)))return
 // Only collapse doubled letters when the two readings agree otherwise.
 if(options[0].replace(/([a-z])\1/g,'$1')!==options[1].replace(/([a-z])\1/g,'$1'))return
 return options[0].length<=options[1].length?options[0]:options[1]
}
export function interruptedCall(b,next,terms={},keep=false){
 if(!next||b.speaker!==next.speaker||b.speakerId!==next.speakerId||b.extra||b.literal||b.sound||
    b.catalogHeading||b.truncated||b.approved||b.sourceEdited||b.corrected||!(b.ocrScore>=.85)||
    !(next.ocrScore>=.95)||!/[!！]$/.test(next.jp)||Object.hasOwn(terms,b.jp))return
 const kana=b.jp?.match(/^([ぁ-ん]{1,2})(?:…+|[.・]{2,})[ッツ]?$/u)?.[1]
 const prefix=kana&&roman(kana)
 if(!prefix||prefix.length<2||Object.hasOwn(terms,kana))return
 const name=nameCall(next,terms,keep)
 if(!name?.startsWith(prefix)||!/[a-z]/.test(name[prefix.length]||''))return
 if(b.ocrScore<.9&&!next.ruby?.startsWith(kana))return
 return prefix+'...'
}
// A weak detector box can split a drawn effect into several OCR fragments.
// One surviving kana must not shift all subsequent dialogue by one row.
export function uncertainFragment(b,blocks){
 return b.origin!=null&&b.confidence<.60&&b.ocrScore<.89&&/^[ぁ-んァ-ヶ]$/u.test(b.jp)&&
   !b.corrected&&!b.approved&&!b.sourceEdited&&!b.literal&&!b.catalogHeading&&
   blocks.some(t=>t!==b&&t.origin===b.origin&&t.ocrScore<.62&&t.confidence<.60&&
     !t.sourceEdited&&!t.approved&&!t.corrected&&!t.literal)
}
export class Translator {
  constructor(modelDir,opts={}){this.grammars=new Map();this.responses=new Map();this.dir=modelDir;this.opts=opts;this.previous=[];}
  open(){
    return this.loading??=this.load()
  }
  async load(){
    if(this.gen)return;
    const profile=this.opts.profile||'fast';
    this.llama=await backend(this.opts.localCUDA?'cuda':this.opts.gpu,this.opts.gpuMemoryPercent);
    const l=this.llama;
    const devices=await l.getGpuDeviceNames();
    if(l.gpu){
      const state=await l.getVramState();
      let limit=gpuRoom(state,this.opts.gpuMemoryPercent);
      if(devices.some(name=>/NVIDIA/i.test(name))){
        const cards=gpuStats(nvidiaMemory()).filter(card=>devices.includes(card.name));
        if(cards.length)limit=Math.min(limit,...cards.map(card=>gpuRoom(card,this.opts.gpuMemoryPercent)*2**20));
      }
      await l.setVramCap(limit);
      console.log('GPU memory: '+Math.round(state.total/2**20)+' MiB detected. Target: '+(this.opts.gpuMemoryPercent??75)+'%.');
    }
    const modelPath=path.join(this.dir,MODELS[profile]);
    const load=async engine=>{
      // Buffered reads reduce cold GPU startup on Windows. Keep mapped
      // weights on CPU and on machines with limited free system memory.
      const buffered=process.platform==='win32'&&engine.gpu==='cuda'&&os.freemem()>=10*1024**3
      this.model=await engine.loadModel({modelPath,...(buffered&&{useMmap:false}),gpuLayers:engine.gpu?{fitContext:{contextSize:4096},...(Number.isInteger(this.opts.gpuLayers)?{max:this.opts.gpuLayers}:{})}:0});
      this.ctx=await this.model.createContext({contextSize:4096,threads:this.opts.threads||Math.min(4,os.availableParallelism()),batchSize:192});
    };
    try{await load(l);}catch(error){
      if(!l.gpu)throw error;
      await l.dispose();
      console.warn('GPU model loading failed. Retrying on CPU.',error.message.slice(0,240));
      this.llama=await backend('cpu');
      await load(this.llama);
    }
    this.seq=this.ctx.getSequence();this.gen=new LlamaCompletion({contextSequence:this.seq});
    this.info={model:MODELS[profile],backend:this.llama.gpu||'CPU',devices:this.llama.gpu?devices:[],threads:this.opts.threads,offloadedLayers:this.model.gpuLayers};
    console.log('Translation backend:',this.info.offloadedLayers?this.info.backend:'CPU',this.info.offloadedLayers?this.info.devices.join(', '):'');
    console.log('Local model:',this.info.model,'| GPU layers:',this.info.offloadedLayers);
  }
  async resetChapter(){
    if(this.loading)await this.loading
    await this.seq?.clearHistory()
    this.previous=[]
    this.responses.clear()
  }
  async ask(user,limit,count=0){
    const key=JSON.stringify([user,limit,count])
    if(this.responses.has(key))return this.responses.get(key)
    await this.open();
    const delay=this.model.gpuLayers&&gpuWait(this.info.devices[0],this.opts.gpuUsagePercent)
    if(delay)await delay
    const chat='<|im_start|>user\n'+user+'<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n';
    const tokens=this.model.tokenize(chat,true);
    if(tokens.length+limit>3990) return '';
    // LlamaCompletion aligns the sequence to the full input before each turn.
    // Keep only the matching prefix instead of discarding it before alignment.
    if(count&&!this.grammars.has(count))this.grammars.set(count,await this.llama.createGrammarForJsonSchema({type:'array',items:{type:'string',minLength:1},minItems:count,maxItems:count}));
    const grammar=this.grammars.get(count);
    const raw=await this.gen.generateCompletion(tokens,{temperature:0,repeatPenalty:false,maxTokens:limit,grammar});
    if(raw.trim()&&!japanese(raw)&&(!count||parseResult(raw,count))){
      if(this.responses.size>=64)this.responses.delete(this.responses.keys().next().value)
      this.responses.set(key,raw)
    }
    return raw
  }
  async translate(blocks,glossary={},keepContext=true,scene={}) {
    alignReadings(blocks,keepContext?scene.history:[],glossary)
    const todo=[],addresses=new Map();
    const noises={'コン':'KNOCK','トン':'TAP','ドン':'BOOM','ボスンッ':'THUMP','ガン':'BANG','カタ':'TAP','カチッ':'CLICK','ピッ':'BEEP'};
    for(const [position,b] of blocks.entries()){
      b.en=''; b.on=false; b.flags=[];
      if(b.approved){b.en=b.approved;b.on=true;b.corrected=true;continue;}
      if(b.extra){b.flags.push('Effect or margin');continue;}
      if(b.disputedNumbers&&!b.sourceEdited){b.flags.push('Conflicting numeric OCR');continue;}
      // Isolated glottal stops and grunts can otherwise invalidate a whole review.
      if(!b.sourceEdited&&b.ocrScore>.94&&/^[.…。]+[うウ]?[っッ][!！.…。]*$/.test(b.jp))
        b.literal=/[うウ]/.test(b.jp)?'...Ugh!':'...!';
      const sound=noises[b.jp];
      if(sound&&!b.sourceEdited&&b.ocrScore>.95&&(b.jp.length>2||blocks.some(a=>a!==b&&a.jp===b.jp&&a.ocrScore>.95))){
        b.literal=sound;b.sound=true;
      }
      if(b.literal&&!b.sourceEdited){b.on=true;b.en=b.literal;continue;}
      if(b.sourceEdited)delete b.literal;
      if(!b.jp||!japanese(b.jp)||/^[ーｰ]+$/.test(b.jp)){b.flags.push('Check source');continue;}
      if(!b.sourceEdited&&(b.truncated||b.ocrScore<.62&&!b.catalogHeading||uncertainFragment(b,blocks))){b.flags.push('Uncertain OCR');continue;}
      if(!b.sourceEdited&&(b.ocrScore<.89||b.confidence<.60))b.flags.push('Check OCR');
      // These short breaths carry punctuation, not a lexical translation.
      // Keep them after the same OCR checks as all other dialogue.
      if(!b.sourceEdited&&/^[うウ]?[っッ][.…。]+[!！]*$/.test(b.jp)){
        b.literal=(/^[うウ]/.test(b.jp)?'...Ugh':'...')+(b.jp.match(/[!！]+$/)?.[0].replaceAll('！','!')||'')
        b.on=true;b.en=b.literal;continue
      }
      const call=nameCall(b,glossary,this.opts.keepHonorifics)||
        (b.jp.length<=8&&interruptedCall(b,blocks[position+1],glossary,this.opts.keepHonorifics))
      if(call){
        // The larger draft model uses vocatives to separate fragments
        // from the following sentence. Keep their position in its input.
        if(this.opts.profile==='quality'){
          addresses.set(b,call)
          todo.push(b)
          continue
        }
        b.literal=b.en=call;b.on=true
        continue
      }
      todo.push(b);
    }
    const prior=keepContext?[...(scene.history||this.previous)]:[];
    const historySize=prior.length
    // Collect subject evidence before grouping. A repeated name can be
    // in the next group even though both bubbles are on the same page.
    const calls=participantReadings(blocks,glossary,prior)
    if(this.opts.profile==='fast')for(const b of todo){
      if(b.sourceEdited||b.catalogHeading||!(b.ocrScore>=.9))continue
      if(/[?？]$/.test(b.jp)&&/[ァ-ヶー]{4}/.test(b.jp)){
        const reply=phoneticReply(blocks[blocks.indexOf(b)-1],b,glossary)
        if(reply)calls.set(b,reply)
      }
      const call=b.jp.match(/^([ぁ-ん]{1,3}[ぁぃぅぇぉー]+)([ァ-ヶ][ァ-ヶー]{2,})[.・…!?！？]*$/u)
      if(!call)continue
      const subject=new RegExp('^'+call[2]+'[はが]')
      if(glossary[call[2]]||todo.some(other=>other.ocrScore>=.9&&subject.test(other.jp)))
        calls.set(b,call[1]+'、'+b.jp.slice(call[1].length))
    }
    const approved=blocks.filter(b=>!b.catalogCredit&&(b.approved||b.literal)).map(b=>b.jp+' → '+(b.approved||b.literal));
    const work=async (group)=>{
      const sourceLength=group.reduce((n,r)=>n+r.jp.length,0);
      let result=null;
      if(sourceLength<1450){
        const heading=group.length===1&&group[0].catalogHeading;
        const pair=questionPair(group,blocks)
        // A leading pause can dominate a one-character question and the
        // model returns punctuation alone. Restore the pause after decoding.
        const pauses=[]
        const items=this.opts.instant?group.map((b,i)=>{
          if(b.sourceEdited||!/^(?:\.{3,}|…+)[ぁ-んァ-ヶ一-龯][?？]+$/u.test(b.jp))return b
          pauses.push(i)
          return {...b,jp:b.jp.replace(/^[.…]+/,'')}
        }):group.slice()
        if(calls.size)items.forEach((b,i)=>{if(calls.has(b))items[i]={...b,jp:calls.get(b)}})
        const joins=pair>=0?[[pair,group[pair].jp+'…'+group[pair+1].jp]]:
          this.opts.profile==='fast'?elapsedClauses(items,blocks):[]
        if(!joins.length)joins.push(...delayedSubject(items,blocks))
        const objects=joins.length?[]:objectQuestion(items,blocks)
        joins.push(...objects)
        for(const [i,jp,implicitActor] of joins.slice().reverse())items.splice(i,2,{...group[i],jp,implicitActor})
        const titles=[]
        for(let i=items.length-1;i>=0;i--){
          const fields=headingFields(items[i])
          if(!fields)continue
          titles.push([i,fields[1]])
          items.splice(i,1,...fields.map(jp=>({...items[i],jp})))
        }
        if(this.opts.profile==='fast'&&!heading&&!joins.length&&!titles.length)for(const [i,b] of items.entries()){
          if(!/(?:…+|\.{2,})か[？?。]*$/u.test(b.jp))continue
          const pos=blocks.indexOf(group[i])
          if(echoReply(blocks[pos-2],blocks[pos-1],b))items[i]={...b,echoReply:true}
        }
        const raw=await this.ask(heading?prompt(items,glossary,[],null,[],[],this.opts.instant):prompt(items,glossary,prior,scene.notes,scene.next,approved,this.opts.instant,prior.length-historySize,this.opts.profile==='fast',scene.roles,todo,group.at(-1),scene.eventRefs),
          Math.min(1750,Math.max(112,Math.floor(sourceLength*1.65)+items.length*18+45)),items.length);
        result=parseResult(raw,items.length)?.map((t,i)=>items[i].echoReply?t.replace(/^[―─—-]+\s*/u,''):t.replace(/^[ーｰ]+(?=[.…])/u,''));
        if(result)for(const [i,title] of titles.reverse()){
          const subtitle=japanese(title)?result[i+1].trim():title
          if(!subtitle){result=null;break}
          result.splice(i,2,result[i].trim().replace(/[:：]$/,'')+' · '+subtitle)
        }
        if(result)for(const [i] of joins){
          const parts=splitQuestion(result[i],group[i],group[i+1])
          if(!parts){result=null;break}
          result.splice(i,1,...parts)
        }
        if(result)for(const i of pauses)result[i]='...'+result[i].trim().replace(/^[.…\s]+/,'')
        // Preserve source label punctuation before deciding whether to repeat the batch.
        if(result)result=result.map((t,i)=>normalizeLabels(t,group[i].jp));
        if(result&&result.some((t,i)=>/[|\[\]{}]|<\/?think>|[ぁ-んァ-ヶ一-龯]/i.test(t)||
          group[i].jp.length>=10&&t.replace(/[^a-z]/gi,'').length<5||t.length>Math.max(85,group[i].jp.length*7)))result=null;
      }
      if(!result && group.length>1){
        const mid=Math.ceil(group.length/2);await work(group.slice(0,mid));await work(group.slice(mid));return;
      }
      if(!result){
        const raw=await this.ask('请将以下日语文本翻译为英语，只输出自然简练的英文译文。\n\n'+safe(mangaReading(group[0].jp,glossary)),220);
        result=[raw.trim().replace(/^["“]|["”]$/g,'')];
      }
      result=result.map((text,i)=>dialoguePunctuation(text,group[i]))
      if(group.length===1&&japanese(result[0])){
        // A mixed script answer often contains half of a name. Let the
        // translator see previous translations with the same kanji pair.
        const chunks=Array.from(group[0].jp.matchAll(/(?=([一-龯]{2}))/g),m=>m[1])
        const context=prior.filter(row=>chunks.some(k=>row.includes(k))&&row.includes('→')).slice(-3)
        const hint=context.length?'参考前文人名译法：'+safe(context.join('\n')).slice(-420)+'\n':''
        const retry=await this.ask(hint+'将下面的日文翻译成自然的英语。人名用日语罗马字，只输出英文译文。\n'+safe(mangaReading(group[0].jp,glossary)),160);
        if(retry.trim()&&!japanese(retry))result=[retry.trim()];
      }
      group.forEach((b,i)=>{
        if(addresses.has(b)){
          b.literal=b.en=addresses.get(b);b.on=true
          prior.push(b.jp+' → '+b.en)
          return
        }
        let t=result[i].trim().replace(/ー+$/,'!');
        t=normalizeLabels(t,b.jp);
        b.en=t;
        if(!t||/[|\[\]{}]|<\/?think>/i.test(t)||japanese(t)||!/[a-zA-Z]/.test(t)||t.length>Math.max(100,b.jp.length*8)||/(.{7,})\1\1/i.test(t)){
          b.flags.push('Check translation');return;
        }
        b.on=true;if(!b.catalogHeading)prior.push(b.jp+' → '+b.en);
      });
    };
    // Smaller groups keep the draft model from moving adjacent captions.
    const batchSize=this.opts.profile==='fast'?5:14;
    const dialogue=todo.filter(b=>!b.catalogHeading);
    for(const b of todo)if(b.catalogHeading)await work([b]);
    for(let i=0;i<dialogue.length;i+=batchSize)await work(dialogue.slice(i,i+batchSize));
    if(this.opts.profile==='fast'){
      // A shouted foreign name can turn into a phonetic spelling.
      // Compare two neutral name contexts before retaining a spelling.
      if(!this.opts.instant)for(const b of todo){
        const key=b.jp.match(/^([ァ-ヺ][ァ-ヺー]{2,}?)ー+[!！.…]+$/u)?.[1]
        const old=b.en.match(/^([A-Z][a-z]{3,}[ou])[!.,…]*$/)?.[1]
        if(!b.on||!key||!old||b.sourceEdited||b.ocrScore<.94||Object.keys(glossary).some(k=>key.includes(k)))continue
        const options=[]
        for(const prefix of ['彼女の名前は','彼の名前は']){
          const raw=await this.ask('请翻译成英语，只输出译文：'+prefix+key,24)
          const value=raw.trim().match(/^(?:Her|His) name is ([A-Z][a-z]{3,})[.!]?$/)?.[1]
          if(value)options.push(value)
        }
        const name=chooseSpelling(old,options)
        if(name&&name!==old){
          b.spelling={key,old,name}
          b.en=b.en.replace(old,name)
        }
      }
      // A subject and a passive verb in separate boxes can reverse the roles.
      // Check them together and require both names to survive the second pass.
      for(let i=1;i<blocks.length;i++){
        const a=blocks[i-1],b=blocks[i];
        if(!a.on||!b.on||a.corrected||b.corrected||a.literal||b.literal||a.extra||b.extra||
           !/が$/.test(a.jp)||!/^.{1,36}に.{1,12}され/.test(b.jp)||/\bby\b/i.test(b.en))continue;
        const names=t=>t.match(/\b[A-Z][a-z]{2,}\b/g)?.filter(s=>!['The','That','This','His','Her','She','It','They'].includes(s))||[];
        const first=names(a.en),second=names(b.en);
        if(!first.length||!second.length)continue;
        const raw=await this.ask('请将以下日语文本翻译为英语，只输出自然简练的英文译文。\n\n'+safe(mangaReading(a.jp+b.jp,glossary)),180);
        const parts=raw.trim().match(/^([^|\n]{2,140}?) ((?:is|was|were|are|will be|would be|has been|had been) [^|\n]{1,60}\bby [^|\n]{2,140})$/i);
        if(!parts||japanese(raw)||/[<>{}\[\]]/.test(raw)||!first.every(n=>parts[1].includes(n))||
          !second.every(n=>parts[2].split(/\bby\b/i).at(-1).includes(n))||
          [...(a.en+b.en).matchAll(/\d+/g)].some(m=>!raw.includes(m[0]))){
          b.flags.push('Check passive subject');continue;
        }
        a.en=parts[1];b.en=parts[2];
      }
    }
    this.previous=keepContext?dialogue.filter(b=>b.on).slice(-3).map(b=>b.en):[];
  }
  async close(){if(this.loading)await this.loading.catch(()=>{});this.loading=null;this.responses.clear();this.grammars.clear();if(this.llama)await this.llama.dispose();this.gen=null;}
}

import {roman} from './roman.mjs'
import {introductionReading,givenReadings} from './surnames.mjs'
import adjectives from './adjectives.json' with {type:'json'}
import {hints} from './dictionary.mjs'
import {mangaReading,alignReadings} from './lexicon.mjs'
import {gpuWait} from './gpu-usage.mjs'
import {gpuRoom,gpuStats,nvidiaMemory} from './hardware.mjs';
import path from 'node:path';
import os from 'node:os';
import {getLlama,LlamaCompletion,LlamaLogLevel} from 'node-llama-cpp';
export const MODELS={fast:'Index-Translate-2B.Q5_K_M.gguf',quality:'Index-Translate-9B.Q4_K_M.gguf'};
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
export function dialoguePunctuation(text){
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
export function standardDialogue(lines){
 const text=lines.map(b=>b.jp)
 const regional=text.some(s=>/ワイ(?:等|ら|が|は|の|も|を)|でんな|まへん|やねん|せやな/.test(s))
 if(!regional&&!text.some(s=>/あ[～~〜ー]+し(?:ら|達|たち)|の(?:思い|想い|気持ち|言葉|伝言)[はを]伝え|を任されてい|^はい(?:なん|何)/.test(s)))return text
 for(const [i,b] of lines.entries()){
   if(b.corrected||b.approved||b.sourceEdited||!(b.ocrScore>=.88))continue
   // Casual contractions can run directly into a katakana noun in vertical OCR.
   text[i]=b.jp.replace(/(^|[、。!！?？\s]|ウケる|マジで)あ[～~〜ー]+し(?:ら|達|たち)(?=[はがのもをでにとァ-ヺ一-龯])/g,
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
   if([a,b].some(r=>r.catalogHeading||r.sourceEdited||r.corrected||!(r.ocrScore>=.9&&r.h>r.w)))return false
   const gap=b.y-a.y-a.h
   return gap>=0&&gap<Math.min(a.h,b.h)*.6&&Math.abs(a.x-b.x)<=Math.max(a.w,b.w)&&
     /^[^。！？!?]{5,}[うくぐすつぬぶむるた]と$/.test(a.jp)&&/^[一-龯][ぁ-ん]{2,9}[?？]$/.test(b.jp)
 })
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
function prompt(items,glossary,previous,notes,following,approved,instant,localLines=0) {
  const readings=new Map()
  const texts=standardDialogue(items,glossary).map((jp,i)=>{
    const b=items[i]
    if(instant&&!b.corrected&&!b.sourceEdited&&!b.approved){
      adjectiveReading(jp,glossary,readings)
      for(const pair of contractedNegatives(jp,glossary))readings.set(...pair)
    }
    return safe(mangaReading(jp,glossary)).replace(/([一-龯])[ーｰ]{2,}(?=[!！?？]+$)/u,'$1')
      .replace(/ー{2,}$/,'！').replace(/^[―—](?=\.\.\.)/,'').replace(/\.{3,}/g,'…')
  });
  const terms=Object.entries(glossary).filter(([a])=>texts.some(s=>s.includes(a))).map(([k,v])=>safe(k)+' = '+safe(v)).join(', ');
  const context=hints(texts,glossary)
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
    const count=context&&items.length>=3?Math.min(3,localLines):3
    if(count&&previous?.length)rules.push('前文仅供参考：'+previous.slice(-count).map(safe).join(' | ').slice(-240))
    if(readings.size)rules.push('注意口语的褒贬语气。'+[...readings].map(pair=>pair.join('=')).join('，'))
    return rules.join('\n')+'\n原文：'+JSON.stringify(texts)
  }
  const p=[
    '请将以下日语漫画对白翻译成英语，并且严格遵循所有约束要求。','',
    '〖源文〗',JSON.stringify(texts),'','〖约束要求〗',
    '1. 〖硬性要求〗保留 JSON 数组格式和原来顺序，必须正好有 '+texts.length+' 个字符串。一句对应一项，不能增减或合并。只翻译字符串内容。',
    '2. 〖注意〗按同一页的上下文理解说话人、省略的主语与称呼。译文简洁、自然，使用英语母语者在漫画里的口语和缩写，保留情绪，不添加信息。'
  ];
  if(guidance)p.push(guidance)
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
      this.model=await engine.loadModel({modelPath,gpuLayers:engine.gpu?{fitContext:{contextSize:4096},...(Number.isInteger(this.opts.gpuLayers)?{max:this.opts.gpuLayers}:{})}:0});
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
    const todo=[];
    const noises={'コン':'KNOCK','トン':'TAP','ドン':'BOOM','ボスンッ':'THUMP','ガン':'BANG','カタ':'TAP','カチッ':'CLICK','ピッ':'BEEP'};
    for(const b of blocks){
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
      if(!b.sourceEdited&&(b.truncated||b.ocrScore<.62&&!b.catalogHeading)){b.flags.push('Uncertain OCR');continue;}
      if(!b.sourceEdited&&(b.ocrScore<.89||b.confidence<.60))b.flags.push('Check OCR');
      // These short breaths carry punctuation, not a lexical translation.
      // Keep them after the same OCR checks as all other dialogue.
      if(!b.sourceEdited&&/^[うウ]?[っッ][.…。]+[!！]*$/.test(b.jp)){
        b.literal=(/^[うウ]/.test(b.jp)?'...Ugh':'...')+(b.jp.match(/[!！]+$/)?.[0].replaceAll('！','!')||'')
        b.on=true;b.en=b.literal;continue
      }
      todo.push(b);
    }
    const prior=keepContext?[...(scene.history||this.previous)]:[];
    const historySize=prior.length
    const approved=blocks.filter(b=>!b.catalogCredit&&(b.approved||b.literal)).map(b=>b.jp+' → '+(b.approved||b.literal));
    const work=async (group)=>{
      const sourceLength=group.reduce((n,r)=>n+r.jp.length,0);
      let result=null;
      if(sourceLength<1450){
        const heading=group.length===1&&group[0].catalogHeading;
        const pair=questionPair(group,blocks)
        const items=group.slice()
        if(pair>=0)items.splice(pair,2,{...group[pair],jp:group[pair].jp+'…'+group[pair+1].jp})
        const titles=[]
        for(let i=items.length-1;i>=0;i--){
          const fields=headingFields(items[i])
          if(!fields)continue
          titles.push([i,fields[1]])
          items.splice(i,1,...fields.map(jp=>({...items[i],jp})))
        }
        const raw=await this.ask(heading?prompt(items,glossary,[],null,[],[],this.opts.instant):prompt(items,glossary,prior,scene.notes,scene.next,approved,this.opts.instant,prior.length-historySize),
          Math.min(1750,Math.max(112,Math.floor(sourceLength*1.65)+items.length*18+45)),items.length);
        result=parseResult(raw,items.length)?.map(t=>t.replace(/^[ーｰ]+(?=[.…])/u,''));
        if(result)for(const [i,title] of titles.reverse()){
          const subtitle=japanese(title)?result[i+1].trim():title
          if(!subtitle){result=null;break}
          result.splice(i,2,result[i].trim().replace(/[:：]$/,'')+' · '+subtitle)
        }
        if(result&&pair>=0){
          const parts=splitQuestion(result[pair],group[pair],group[pair+1])
          if(parts)result.splice(pair,1,...parts)
          else result=null
        }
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
      result=result.map(dialoguePunctuation)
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

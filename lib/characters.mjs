import {roman} from './recover-text.mjs'
import {overlap} from './vision.mjs'
const area=a=>a.w*a.h
const round=x=>+x.toFixed(3)
const inside=(b,p)=>overlap(b,p)/area(b)
function panel(b,panels){
 const hits=panels.filter(p=>inside(b,p)>.72)
 return hits.length===1?hits[0]:undefined
}
// Keep column order within a frame. Only exchange complete neighbouring
// panels with a common top and bottom, never an inset or a spanning caption.
export function panelOrder(blocks,panels){
 const entries=blocks.filter(b=>!b.extra)
 const at=entries.map(b=>panel(b,panels))
 const reordered=[...entries]
 for(let i=0;i<at.length;){
   const a=at[i]
   if(!a){i++;continue}
   let end=i+1
   while(end<at.length){
     const b=at[end]
     if(!b||Math.abs(a.y-b.y)>.16*Math.min(a.h,b.h)||Math.min(a.h,b.h)<.72*Math.max(a.h,b.h))break
     if(at.slice(i,end).some(p=>p!==b&&overlap(p,b)>.1*Math.min(area(p),area(b))))break
     end++
   }
   const row=entries.slice(i,end).sort((l,r)=>panel(r,panels).x-panel(l,panels).x)
   reordered.splice(i,row.length,...row)
   i=end
 }
 const order=entries.map(b=>b.order)
 reordered.forEach((b,j)=>b.order=order[j])
 blocks.sort((a,b)=>a.order-b.order)
}
// Display lettering is translated for the reader, but is not evidence
// that the nearest portrait spoke or addressed someone.
const editorial=b=>b.banner||b.display||b.catalogTitle||b.catalogCredit||b.margin
const spoken=b=>b.on&&!b.extra&&!editorial(b)&&b.jp&&!b.dictionaryId&&!/^[【「]|^[ぁ-んァ-ヶー]{1,3}$/.test(b.jp)
const unique=items=>[...new Set(items)]
const stable=s=>/^[A-Z][A-Za-z'’-]{1,26}(?: [A-Z][A-Za-z'’-]{1,26}){0,2}$/.test(s)
const norm=s=>s.normalize('NFKC').trim()
// Japanese direct address is evidence about the listener. It supplies
// no evidence that the speaker bears this name.
export function address(jp,names){
 const line=norm(jp).replace(/^[「『….\s]+/,'').replace(/くー+ん(?=[!！?？.…]|$)/,'くん')
 const matched=Object.entries(names).filter(([key,en])=>{
   const name=norm(key)
   if(!stable(en)||!/^[ァ-ヺー一-龯ぁ-ん]{2,18}$/.test(name)||!line.startsWith(name))return false
   return /^(?:さん|さま|様|くん|君|ちゃん|殿|先輩|先生)?(?:[,、!！?？…]|貴方|あなた|お前|君[はが]|$)/.test(line.slice(name.length))
 })
 if(matched.length===1)return matched[0][1]
}
// Keep these hints relative to the bubble. A quoted source is not the
// speaker in the panel. Never assign a voice just because a face is nearby.
export function bubbleRoles(blocks,names={},tracks,cast){
 const roles={}
 for(const b of blocks){
   if(b.extra||editorial(b)||b.sound||b.literal||b.approved||b.corrected||b.sourceEdited||
      b.truncated||!(b.ocrScore>=.9)||!b.jp||b.index==null||/[「『]/.test(b.jp))continue
   const role={}
   const call=b.jp.replace(/^[ぁ-ん]{1,3}[ぁぃぅぇぉー]+、?(?=[ァ-ヶ])/u,'')
   const listener=address(call,names)
   if(listener)role.listener=listener
   const report=b.jp.match(/^([ァ-ヶ][ァ-ヶー]{2,})[はが].+(?:って|と)言/)
   if(report&&stable(names[report[1]]||'')&&names[report[1]]!==listener)
     role.reported=[report[1],names[report[1]]]
   if(tracks&&cast&&b.person?.score>=.94&&b.person.speech>=.9){
     const [a,c]=candidates(b,tracks)
     const actor=cast[b.person.index]
     if(a?.i===b.person.index&&a.score-(c?.score||0)>=.16&&actor?.source==='local'&&
        stable(actor.name||'')&&actor.name!==listener&&actor.name!==role.reported?.[1]&&!mentionsOther(b,actor.name))
       role.speaker=actor.name
   }
   if(Object.keys(role).length)roles[b.index]=role
 }
 return roles
}
export function localizeAddress(b,names,keep=false){
 if(!b.on||b.extra||b.corrected||b.approved||!b.jp||!b.en)return
 // A printed name reading supplies both components in the preferred order.
 // Only reorder exact pairs in a label. Leave other people's names alone.
 if(!b.sourceEdited&&b.nameReadings&&b.ruby){
   for(const [key,value] of Object.entries(b.nameReadings)){
     const full=names[key]||value
     if(!b.jp.startsWith(key)||!stable(full)||full.split(' ').length!==2)continue
     const reversed=full.split(' ').reverse().join(' ')
     if(b.en.startsWith(reversed)&&/^(?:,|$)/.test(b.en.slice(reversed.length))){
       b.en=full+b.en.slice(reversed.length).replace(/,$/,'')
     }
   }
 }
 // In a request, the person marked with に is the intended actor.
 // Check for a contradictory English source before retaining "from".
 if(!keep&&!b.sourceEdited&&b.ocrScore>=.94){
   const reversed=b.en.match(/\byou(?:['’]d| would| could| to) take over from ([A-Z][a-z]+)(?=[?!.…]*$)/)
   if(reversed&&Object.entries(names).some(([key,value])=>{
     if(value!==reversed[1]||!/^[ぁ-龯ー]{2,18}$/.test(key)||b.jp.includes(key+'から'))return false
     return new RegExp(key+'(?:さん|くん|君|ちゃん|様)に引き継いで(?:ほしい|欲しい|もらいたい)').test(b.jp)
   }))b.en=b.en.replace('take over from '+reversed[1],'take over, '+reversed[1])
 }
 if(b.ocrScore>=.94&&!b.sourceEdited){
   const requests=Object.entries(names).filter(([jp,en])=>stable(en)&&/^[ぁ-龯ー]{2,18}$/.test(jp)&&
     new RegExp(jp+'(?:さん|くん|君|ちゃん|様)に[^。！？]{1,14}[てで](?:ほしい|欲しい|もらいたい)').test(b.jp)&&
     /\b(?:you|your)\b/i.test(b.en)&&b.en.includes(en))
   if(requests.length===1){
     b.addressee=requests[0][1]
     // The printed honorific ends before the request particle. A trailing
     // English vocative has no additional name component in that position.
     if(!keep&&/^[A-Z][a-z]{2,}$/.test(b.addressee)){
       const suffix=new RegExp(', ('+b.addressee+')-[a-z]{2,7}(?=[.?!…]*$)')
       if(suffix.test(b.en)){
         b.nameBefore=b.en.match(suffix)[0].slice(2)
         b.en=b.en.replace(suffix,', $1')
       }
     }
   }
 }
 const name=address(b.jp,names)
 if(!name)return
 b.addressee=name
 const m=b.en.match(/^((?:[“"‘']|\.{3}|…)*)(?:(?:Mr|Miss|Ms|Mrs)\.?\s+)?([A-Z][a-zA-Z'’-]{1,25})(?=[!?,…]|$)/)
 if(!m||/^(?:No|Yes|You|Hey|Why|Wait|Oh|Hi|Hello|Sir|What|Please|Stop|Look|Now|Help|Thanks|Thank|Sorry|Well|So|Okay|Right|Yeah|How|Great|Listen|Master|Lord|Lady|Brother|Sister|Father|Mother)$/.test(m[2]))return
 if(m[2]!==name&&m[2][0].replace('R','L')!==name[0].replace('R','L'))return
 if(keep||m[2]===name)return
 b.nameBefore=m[0]
 b.en=m[1]+name+b.en.slice(m[0].length)
}
function localGroups(s){
 const {people,panels,affinity}=s
 const groups=people.map((_,i)=>i),by=people.map(p=>panel(p,panels))
 const edges=[]
 for(let i=0;i<people.length;i++)for(let j=0;j<i;j++){
   if((affinity[i][j]>=.95||affinity[i][j]>=.88&&dot(unit(people[i]),unit(people[j]))>=.91)&&by[i]&&by[j]&&by[i]!==by[j])edges.push([i,j,affinity[i][j]])
 }
 for(const [i,j] of edges.sort((a,b)=>b[2]-a[2])){
   const a=groups[i],b=groups[j]
   if(a===b||groups.some((g,x)=>g===a&&groups.some((h,y)=>h===b&&by[x]===by[y])))continue
   groups.forEach((g,x)=>{if(g===a||g===b)groups[x]=Math.min(a,b)})
 }
 return groups
}
function candidates(b,s){
 const p=panel(b,s.panels)
 if(!p)return []
 const regions=s.texts.filter(t=>t.links&&inside(t,p)>.7&&overlap(t,b)>.55*Math.min(area(t),area(b))&&overlap(t,b)>.15*area(t))
 if(!regions.length)return []
 return s.people.flatMap((person,i)=>{
   if(panel(person,s.panels)!==p)return []
   return [{i,score:round(regions.reduce((a,t)=>a+t.links[i],0)/regions.length),speech:Math.max(...regions.map(t=>t.dialog))}]
 }).sort((a,b)=>b.score-a.score)
}
const unit=p=>{
 const bytes=Buffer.from(p.appearance,'base64')
 const v=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
 const length=Math.hypot(...v)
 return v.map(t=>t/length)
}
const dot=(a,b)=>a.reduce((r,x,i)=>r+x*b[i],0)
const vote=(map,key,name)=>{
 if(!map.has(key))map.set(key,new Set())
 map.get(key).add(name)
}
const only=set=>set?.size===1?[...set][0]:undefined
const personKey=(id,j)=>id.slice(0,12)+'/'+j
// A call names the listener. Demand both the Japanese call and its English vocative.
function calledName(b){
 if(!b.jp||!b.en||!(b.ocrScore>=.9)||b.corrected||b.approved||b.sourceEdited)return
 if(!/^(?:[.…、\s]*)(?:(?:ね[ぇえー]+|お[ーぉ]*い|やあ|もしもし|ちょっと)[、!！\s]*)+[ぁ-龯ー]{2,12}[!！?？。…]*$/.test(b.jp))return
 const word=b.en.match(/^(?:[.…\s]*)(?:(?:hey|hello|hi|yo|listen|excuse me)[!,.\s]+)+(?:(?:Mr|Miss|Ms|Mrs)\.?\s+)?([A-Z][a-z]{2,})(?:[- ](?:san|kun|chan|sama))?[!?.…]*$/i)?.[1]
 if(!word||!stable(word))return
 const call=b.jp.replace(/^[.…、\s]*(?:(?:ね[ぇえー]+|お[ーぉ]*い|やあ|もしもし|ちょっと)[、!！\s]*)+/,'')
   .replace(/[!！?？。…]+$/,'').replace(/(?:さん|くん|ちゃん|様)$/,'')
 const kana=call.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
 if(roman(kana)===word)return word
}
function introduction(b){
 if(!b.jp||!(b.ocrScore>=.9)||b.approved||b.corrected||b.sourceEdited||b.extra||!b.on||editorial(b))return
 if(!/^(?:僕|私|俺|わたし|あたし|ワイ)は[ァ-ヺー・]{3,}[。!！]*$/.test(b.jp)&&!/[ァ-ヺー]{3,}(?:と申します|といいます|と言います|いうて)[。!！]*$/.test(b.jp)||/[「『]|(?:彼|あの人|彼女)(?:の名前)?[はが]/.test(b.jp))return
 return true
}
function selfName(b){
 if(!introduction(b))return
 const self=s=>s?.match(/^(?:And )?(?:I['’]m|I am|My name is) ([A-Z][a-z]{2,}(?:-[A-Z][a-z]{2,})?)(?=[,.!]| of the |$)/)?.[1]
 const name=self(b.en)
 if(name&&!/^(?:Human|Demon|Hero|Dragon|Monster|Knight|King|Queen|Teacher|Student|Captain|Soldier|Girl|Boy|Man|Woman|God|Goddess|Master|Lord|Lady|Sorry|Fine|Ready|Here|Okay|Good|Home|Back|Right|Happy|Alone)$/.test(name)&&(!b.draft||self(b.draft)===name)&&!b.en.includes(' called '))return name
}

// Compare directly observed speakers across nearby pages. Reject a close
// rival in either direction and never infer a name from an anonymous link.
export function linkBatch(group,recent){
 for(const page of group){
   linkPortraits(page,recent)
   // Keep only portrait evidence. Never hold page pixels or masks here.
   const {id,chapter,cast,det:{blocks}}=page
   recent.push({id,chapter,cast,det:{blocks}})
   if(recent.length>4)recent.shift()
 }
}

export function linkPortraits(current,previous){
 if(!current.cast?.length)return
 const speakers=p=>{
   const linked=new Set(p.det.blocks.filter(b=>b.on&&!b.extra&&b.person?.score>=.88&&!editorial(b)).map(b=>b.person.index))
   return p.cast.filter((c,i)=>linked.has(i)&&c.rect[2]>0&&c.rect[3]>0)
 }
 const here=speakers(current)
 const past=previous.filter(p=>p.cast&&p.id!==current.id&&p.chapter===current.chapter).slice(-4)
 for(const c of here){
   if(c.match||c.source||c.name)continue
   let best
   for(const p of past){
     for(const a of speakers(p)){
       if(a.match||a.name||a.source)continue
       const score=dot(c.v,a.v)
       if(score<.945||!Number.isFinite(score)||score<=best?.score)continue
       if(current.cast.some(t=>t.key!==c.key&&dot(t.v,a.v)>score-.035)||
          p.cast.some(t=>t.key!==a.key&&dot(t.v,c.v)>score-.035))continue
       best={a,score}
     }
   }
   if(!best||current.cast.some(t=>t.match===best.a.key&&t.key!==c.key))continue
   for(const t of current.cast)if(t.key===c.key){
     t.match=best.a.key;t.similarity=round(best.score);t.source='appearance'
   }
 }
}

export function trackPage({id,det:{blocks},tracks:s},names,catalog={}){
 if(!s)return
 const listenerOf=b=>{
   const local=address(b.jp,names)||calledName(b)
   if(local||b.corrected||b.approved||b.sourceEdited||!(b.ocrScore>=.9))return local
   const target=address(b.jp,catalog)
   if(target&&b.en?.split(/[^A-Za-z]+/).includes(target))return target
 }
 const groups=localGroups(s),votes=new Map(),assign=new Map()
 // A single detected figure cannot anchor two different introductions.
 const introductionsByPanel=new Map()
 for(const b of blocks.filter(spoken)){
   const intro=introduction(b),frame=panel(b,s.panels)
   if(frame&&intro)vote(introductionsByPanel,frame,b.jp)
 }
 const disputedIntro=b=>introductionsByPanel.get(panel(b,s.panels))?.size>1
 for(const b of blocks.filter(spoken)){
   const list=candidates(b,s)
   const [top,other]=list
   if(!top)continue
   const listener=listenerOf(b)
   const intro=selfName(b)
   if(introduction(b)&&disputedIntro(b))continue
   if(intro&&top.score>=.94&&top.score-(other?.score||0)>=.16&&intro!==listener)vote(votes,groups[top.i],intro)
   // Exclude the explicitly addressed person in a two person panel.
   if(listener&&list.length===2&&top.score>=.91&&top.score-other.score>=.16)vote(votes,groups[other.i],listener)
   if(b.speaker&&top.score>=.9&&top.score-(other?.score||0)>=.16&&stable(b.speaker)&&b.speaker!==listener)vote(votes,groups[top.i],b.speaker)
   const prior=blocks[blocks.indexOf(b)-1]
   if(prior?.on&&!prior.extra&&prior.ocrScore>=.9&&b.ocrScore>=.9&&top.score>=.94&&top.score-(other?.score||0)>=.2&&
      /^[.… ]*はい[、。…!.！ ]*(?:なん|何|どう)/.test(b.jp)&&!b.sourceEdited&&!prior.sourceEdited){
     const called=listenerOf(prior)
     if(called&&called!==listener&&prior.jp.length<=12)vote(votes,groups[top.i],called)
   }
   assign.set(b,{list,listener})
 }
 // An introduction split over bubbles can be linked even when the name
 // alone has a weak score. Require three independent links in one panel.
 for(const [b,{list:[top,second]}] of assign){
   const intro=selfName(b)
   if(!intro||!top||top.score<.75||top.score-(second?.score||0)<.18)continue
   const frame=panel(b,s.panels)
   const lines=[...assign].filter(([line,{list}])=>panel(line,s.panels)===frame&&list[0].i===top.i&&
     list[0].score>=.75&&list[0].score-(list[1]?.score||0)>=.18)
   if(lines.length<3||!lines.some(([line])=>/初めまして|はじめまして/.test(line.jp)))continue
   const introductions=new Set(lines.map(([line])=>selfName(line)).filter(Boolean))
   if(introductions.size===1)vote(votes,groups[top.i],intro)
 }
 const cast=s.people.map((p,j)=>({key:personKey(id,groups[j]),rect:[p.x,p.y,p.w,p.h],v:unit(p),name:only(votes.get(groups[j])),source:votes.has(groups[j])?'local':undefined}))
 for(const [b,{list,listener}] of assign){
   const options=list.filter(c=>!listener||cast[c.i].name!==listener)
   const [top,other]=options
   const intro=selfName(b)
   if(top&&intro&&intro===cast[top.i].name&&top.score>=.75&&top.score-(other?.score||0)>=.18){
     b.person={index:top.i,score:top.score,speech:top.speech,introduction:true}
     continue
   }
   if(!top||top.score<.8||top.score-(other?.score||0)<.115)continue
   if(top.score<.84&&!s.texts.some(t=>t.links?.[top.i]>=.88&&overlap(t,panel(b,s.panels))>.7*area(t)))continue
   b.person={index:top.i,score:top.score,speech:top.speech}
 }
 for(const [b,{list,listener}] of assign){
   if(b.person||listener||list.length<2)continue
   const frame=panel(b,s.panels)
   const prev=blocks[blocks.indexOf(b)-1]
   if(!prev?.person||!prev.jp||panel(prev,s.panels)!==frame||/[?？]$/.test(prev.jp))continue
   const alternative=list.find(t=>t.i===prev.person.index)
   if(!alternative||alternative.score<.88||list[0].score-alternative.score>.06)continue
   // Keep this possible continuation separate until the independent
   // reviewer agrees on the role and form of address.
   b.continuation={index:alternative.i,score:alternative.score,previous:prev.index}
 }
 return cast
}
// Cross page matches use local anchors only. A propagated match is never
// a new example. A competing name or a close alternative prevents a link.
export function connectCast(pages,prior=[]){
 const anchors=[...prior,...pages.flatMap(p=>p.cast||[])].filter(c=>c.name&&c.source==='local')
 for(const p of pages){
   if(!p.cast)continue
   const votes=new Map(),evidence=new Map()
   for(const c of p.cast){
     if(c.name||c.source)continue
     const ranked=anchors.filter(a=>!a.key.startsWith(p.id.slice(0,12)+'/')).map(a=>({a,value:dot(a.v,c.v)})).sort((a,b)=>b.value-a.value)
     const best=ranked[0]
     if(!best||(best.value<.9&&ranked.filter(t=>t.a.name===best.a.name&&t.value>=.885).length<2)||ranked.some(t=>t.a.name!==best.a.name&&t.value>best.value-.055))continue
     const rival=p.cast.some(t=>t.key!==c.key&&dot(t.v,best.a.v)>best.value-.024)
     if(!rival){
       vote(votes,c.key,best.a.name)
       if(!evidence.has(c.key)||best.value>evidence.get(c.key).value)evidence.set(c.key,best)
     }
   }
   for(const c of p.cast){
     const name=only(votes.get(c.key))
     if(!name||c.name||c.source||[...votes].some(([k,v])=>k!==c.key&&v.has(name))||p.cast.some(t=>t.key!==c.key&&t.name===name))continue
     c.name=name;c.source='appearance'
     c.match=evidence.get(c.key).a.key;c.similarity=round(evidence.get(c.key).value)
   }
 }
}
export function storedAnchors(previous,model,folder){
 const anchors=[]
 for(const p of previous.slice(-48).reverse()){
   const known=p.scene?.portraits?.filter(c=>c.source==='local'&&c.name)
   if(!known?.length)continue
   const s=model.store(folder,p.id).get()
   for(const a of known){
     const region=s?.people[a.index]
     if(region&&[region.x,region.y,region.w,region.h].join()===a.rect.join())anchors.push({...a,v:unit(region)})
   }
   if(anchors.length>=64)break
 }
 return anchors
}
// A cast label can name the listener or the object of a verb. Check both
// languages before allowing that label to vote for a portrait.
function mentionsOther(b,name){
 if(!name||!b.jp||!b.en)return false
 if(b.addressee===name)return true
 const last=name.split(' ').at(-1)
 if(!/^[A-Z][a-z]{2,}$/.test(last))return false
 const target='(?:[A-Z][a-z]+ ){0,3}'+last+'(?:-sama|-san|-kun)?'
 if(/[ァ-ヺー]{2,}(?:様|さん|君|くん|ちゃん|殿|先輩)[!！?？。…]*$/.test(b.jp)&&
    new RegExp('(?:, |^|[!?.] )'+target+'[!?.…]*$').test(b.en))return true
 // A first person relative clause identifies the object, even across a split comparison.
 if(/(?:私|ワイ|俺|僕)が(?:殺した|倒した|救った|助けた|守った)/.test(b.jp)&&
    new RegExp('\\b'+target+'\\b[^.!?]{0,48}\\bI (?:killed|defeated|saved|helped|protected)\\b').test(b.en))return true
 if(/[ァ-ヺー]{2,}(?:さん|様|殿|先輩|君|くん|ちゃん)の/.test(b.jp)&&/(?:俺|私|僕)の/.test(b.jp)&&
    new RegExp('\\b'+target+"(?:['’]s|\\b)").test(b.en))return true
 if(/[ァ-ヺー]{2,}を/.test(b.jp)&&new RegExp('\\b(?:killed|attacked|rescued|saved|defeated|helped|betrayed|protected) '+target+'\\b').test(b.en))return true
 return /[ァ-ヺー]{2,}と(?:戦|闘)/.test(b.jp)&&new RegExp('\\b(?:fighting|fought|battling) (?:against )?'+target+'\\b').test(b.en)
}
export function resolveSpeakers(blocks,known,scene){
 const rejected=new Set()
 const victims=blocks.filter(b=>b.on&&!b.extra&&b.ocrScore>=.9&&/(?:を殺した|が殺した)/.test(b.jp)&&/\bkilled\b/i.test(b.en))
 const anchors=new Map()
 const contradicted=new Map()
 for(const b of blocks){
   if(!b.on||b.extra||editorial(b)||!b.speakerId||b.corrected||b.approved||b.sourceEdited||known.has(b.index))continue
   if(mentionsOther(b,b.speaker))vote(contradicted,b.speakerId,b.speaker)
   if(!(b.ocrScore>=.9)||!/[ァ-ヺー]{3,}(?:と申します|といいます|いうて)[。!！]*$/.test(b.jp))continue
   const name=b.draft?.match(/^(?:And )?(?:I['’]m|I am|My name is) ([A-Z][a-z]{2,})(?=[,.!]|$)/)?.[1]
   if(name&&new RegExp('\\b'+name+'\\b').test(b.en))vote(anchors,b.speakerId,name)
 }
 for(const b of blocks){
   if(!b.on||b.extra||known.has(b.index)||b.corrected||b.approved||b.sourceEdited)continue
   if(editorial(b)){
     if(b.speaker)b.speakerSuggestion=b.speaker
     delete b.speaker;delete b.speakerId;delete b.addressee;delete b.speakerEvidence
     continue
   }
   if(b.comparisonStart!=null&&!b.person){
     const start=blocks.find(a=>a.index===b.comparisonStart)
     if(start?.speaker&&mentionsOther(b,start.speaker)&&!known.has(start.index)&&!start.corrected&&!start.approved&&!start.sourceEdited){
       rejected.add(start.speaker)
       start.speakerSuggestion=start.speaker
       delete start.speaker;delete start.speakerId
       start.flags.push('Check speaker')
     }
     if(start?.speaker&&start.speakerId&&!mentionsOther(b,start.speaker)){
       if(b.speaker&&b.speaker!==start.speaker)b.speakerSuggestion=b.speaker
       b.speaker=start.speaker;b.speakerId=start.speakerId
       b.speakerEvidence='Continuation of comparison'
     }else if(start&&!start.speaker&&start.speakerSuggestion===b.speaker){
       delete b.speakerId;b.speakerSuggestion=b.speaker;delete b.speaker
     }
   }
   const listener=calledName(b)
   if(listener&&stable(listener))b.addressee=listener
   const intro=selfName(b)
   const anchor=only(anchors.get(b.speakerId))||(!b.speakerId&&intro)
   const other=!!(listener&&b.speaker?.split(" ").at(-1)===listener)||mentionsOther(b,b.speaker)||contradicted.get(b.speakerId)?.has(b.speaker)
   if(other&&b.speaker)rejected.add(b.speaker)
   if(!other&&(!anchor||b.speaker===anchor))continue
   if(b.speaker)b.speakerSuggestion=b.speaker
   if(anchor&&!mentionsOther(b,anchor)&&!contradicted.get(b.speakerId)?.has(anchor)){
     b.speaker=anchor;b.speakerEvidence=b.speakerId?'Self introduction and matching portrait':'Self introduction'
   }else if(other){
     delete b.speaker;delete b.speakerId
     b.flags.push('Check speaker')
   }
 }
 separateReplies(blocks,known)
 // Reviewer summaries share their cast with chapter memory. A rejected
 // identity must not reappear as a fact via a summary or a relationship.
 if(!scene)return
 // A reported victim in a past event is weak evidence for a current speaker.
 // Keep the suggestion for inspection unless an independent source confirms it.
 if(victims.length)for(const b of blocks){
   const name=b.speaker
   if(!name||!/^[A-Z][a-z]{2,}$/.test(name)||b.corrected||b.approved||b.sourceEdited||known.has(b.index))continue
   if(!victims.some(v=>mentionsOther(v,name)))continue
   if(scene.portraits?.some(p=>p.name===name)||blocks.some(t=>selfName(t)===name||t.speaker===name&&known.has(t.index)))continue
   rejected.add(name)
   b.speakerSuggestion=name
   delete b.speaker
   if(!b.flags.includes('Check speaker'))b.flags.push('Check speaker')
 }
 if(!rejected.size)return
 for(const name of rejected){
   if(blocks.some(b=>b.speaker===name&&(known.has(b.index)||b.approved||b.corrected||selfName(b)===name))||
      scene.portraits?.some(p=>p.name===name&&p.source==='local'))rejected.delete(name)
 }
 if(!rejected.size)return
 scene.uncertainNames=[...new Set([...(scene.uncertainNames||[]),...rejected])]
 scene.cast=scene.cast.filter(([name])=>!rejected.has(name))
 scene.links=scene.links.filter(([a,,b])=>!rejected.has(a)&&!rejected.has(b))
 if([...rejected].some(name=>scene.summary?.includes(name))){
   scene.unverifiedSummary=scene.summary
   scene.summary=''
 }
}
// An off-panel reply can be closer to the questioner's face than its own.
function separateReplies(blocks,known){
 const lines=blocks.filter(b=>b.on&&!b.extra&&!editorial(b)&&!b.sound&&!b.literal)
 for(let i=1;i<lines.length;i++){
   const answer=lines[i],question=lines[i-1]
   if(known.has(answer.index)||answer.corrected||answer.approved||answer.sourceEdited||
      !(answer.ocrScore>=.9&&question.ocrScore>=.9)||!question.speakerId||
      (answer.speakerId!==question.speakerId&&(answer.speaker||answer.speakerId||!answer.speakerSuggestion))||!/[?？]\s*$/.test(question.jp)||
      !/^[.…、 ー]*(?:はい|いいえ|うん|わかりました|分かりました)(?:[。!！、.…\s]|$)/.test(answer.jp)||
      !/^[.…\s]*(?:[yn]-)?(?:yes|no|yeah|okay|sure|understood|i understand)\b/i.test(answer.en))continue
   const target=question.addressee||(/(?:くれます|もらえます|お願い|頼む|いいです|できる)/.test(question.jp)&&lines[i-2]?.addressee)
   const earlier=target&&lines.slice(0,i-1).filter(b=>b.speaker===target&&b.speakerId&&b.speakerId!==question.speakerId)
   const ids=new Set((earlier||[]).map(b=>b.speakerId))
   // The reviewer may already have rejected the same face. A confirmed
   // addressee and an independent earlier portrait can resolve that conflict.
   const named=ids.size===1&&target!==question.speaker
   if(!answer.speakerId&&(!named||answer.speakerSuggestion!==target))continue
   if(answer.speaker)answer.speakerSuggestion=answer.speaker
   delete answer.speaker;delete answer.speakerId;delete answer.person
   if(named){
     answer.speaker=target;answer.speakerId=[...ids][0];answer.speakerEvidence='Reply to a named request'
   }else{
     answer.flags.push('Check speaker')
     answer.speakerEvidence='Reply outside the visible speaker turn'
   }
 }
}
export function applyCast(blocks,scene,cast,known){
 if(!scene)return
 if(cast)scene.portraits=cast.map(({v,...c},index)=>({...c,index}))
 const support=new Map(),roles=new Map(),labels=new Map()
 for(const b of blocks){
   if(!b.continuation||!b.speaker||b.corrected||known.has(b.index))continue
   const prev=blocks.find(a=>a.index===b.continuation.previous)
   if(!prev?.addressee||prev.speaker!==b.speaker||!/^you\b/i.test(b.en)||/\bI\b/.test(b.en))continue
   b.person={...b.continuation,speech:prev.person.speech}
 }
 for(const b of blocks){
   const portrait=cast?.[b.person?.index]
   if(!portrait||editorial(b)||b.extra||!b.on||b.flags.includes('Conflicting speaker turns'))continue
   support.set(portrait.key,(support.get(portrait.key)||0)+1)
   if(mentionsOther(b,b.speaker))continue
   if(b.speaker&&!/^(?:speaker|unknown|narrator)$/i.test(b.speaker))vote(labels,portrait.key,b.speaker)
   if(b.speaker&&portrait.name&&b.person.score>=.93&&b.speaker!=='Speaker')vote(roles,b.speaker,portrait.name)
 }
 for(const b of blocks){
   if(known.has(b.index)||b.approved||b.corrected||!b.on||b.extra)continue
   const portrait=cast?.[b.person?.index]
   let speaker=b.speaker
   const disputed=b.flags.includes('Speaker name also used for another person')&&b.speakerSuggestion&&
     blocks.some(q=>q!==b&&q.person&&q.person.index===b.person?.index&&q.speaker&&q.speaker!==b.speakerSuggestion)
   if(disputed&&!portrait?.name){
     delete b.person;delete b.speakerId
     continue
   }
   const conflict=b.flags.includes('Conflicting speaker turns')
   const motion=b.dictionaryId&&/^[ぁ-んァ-ヶー]{2,4}$/.test(b.jp)
   if(motion||editorial(b)||/^(?:speaker|unknown|narrator|speaker or \?)$/i.test(speaker||''))speaker=undefined
   if(motion||editorial(b))delete b.person
   else if(portrait&&!(conflict&&/^(?:はい|うん)/.test(b.jp))){
     const multi=support.get(portrait.key)>=2
     const reported=b.person.speech<.17&&!speaker&&!portrait.name&&
       /(?:彼女|彼ら|彼|[ァ-ヺー]{3,})(?:を|が|は)/.test(b.jp)&&
       !/(?:俺|僕|私|わたし|お前|あなた|[!?！？])/.test(b.jp)&&!(/\b(?:I|you|we|my|our)\b/i.test(b.en))
     if(reported){b.speakerEvidence='Third person narration';delete b.person;continue}
     const supported=b.person.introduction||b.person.speech>=.4||b.person.score>=.94||conflict&&b.person.score>=.89||multi||portrait.name&&b.person.score>=.89
     if(supported){
       b.speakerId=portrait.match||portrait.key
       if(portrait.name&&portrait.name!==b.addressee)speaker=portrait.name
       if(!speaker&&only(labels.get(portrait.key)))speaker=only(labels.get(portrait.key))
       if(!speaker&&(b.person.speech>=.28||multi))speaker='Character '+(cast.findIndex(c=>c.key===portrait.key)+1)
     }
   }else if(conflict)delete b.person
   if(!portrait&&speaker&&only(roles.get(speaker))&&blocks.every(q=>q.speaker!==speaker||!q.person||cast?.[q.person.index]?.name===only(roles.get(speaker))))speaker=only(roles.get(speaker))
   if(speaker===b.addressee)speaker=undefined
   if(b.speaker!==speaker){
     if(b.speaker)b.speakerSuggestion=b.speaker
     if(speaker)b.speaker=speaker
     else delete b.speaker
   }
 }
 // Identical role labels can refer to different people in the same scene.
 const rolesByKey=new Map()
 for(const b of blocks)if(b.speakerId&&b.speaker&&/^(?:(?:young|older|little) )?(?:woman|man|boy|girl|male|female|character)$/i.test(b.speaker))vote(rolesByKey,b.speaker,b.speakerId)
 for(const b of blocks){
   const keys=rolesByKey.get(b.speaker)
   if(keys?.size>1&&b.speakerId&&!known.has(b.index)&&!b.approved&&!b.corrected)b.speaker+=' '+([...keys].indexOf(b.speakerId)+1)
 }
}

export function characterHistory(pages){
 const index=new Map(),addresses=[],mentions=[]
 for(const {id,scene,lines,catalog} of pages){
   for(const ref of catalog?.references||[]){
     if(lines?.some(b=>b.index===ref.index&&b.jp?.normalize('NFKC').includes(ref.jp)))
       mentions.push({id,series:catalog.url,...ref})
   }
   for(const p of scene?.portraits||[]){
     if(!p.name)continue
     if(!index.has(p.name))index.set(p.name,{name:p.name,observations:[]})
     const list=index.get(p.name).observations
     if(!list.some(e=>e.id===id&&e.key===p.key))
       list.push({id,key:p.key,source:p.source,match:p.match,similarity:p.similarity})
   }
   for(const b of lines||[])if(b.addressee&&b.addressee!==b.speaker){
     addresses.push({id,index:b.index,from:b.speakerId||b.speaker||null,to:b.addressee})
   }
 }
 return {portraits:[...index.values()],addresses,...mentions.length&&{mentions}}
}

const firstPerson=s=>unique(s.match(/俺|僕|わたくし|わたし|あたし|おれ|ぼく|私|拙者|わし/g)||[])
// A first person pronoun alone cannot identify a narrator. Keep only
// named, independently linked examples. Scope them to this chapter.
export function voiceExamples(group){
 const refs=[]
 for(const p of group)for(const b of p.det.blocks){
   const c=p.cast?.[b.person?.index]
   if(!c?.name||b.person.score<.92||editorial(b)||b.extra||!b.on||/[「」『』]|(?:俺|僕|私)(?:たち|達|ら)/.test(b.jp))continue
   const pronouns=firstPerson(b.jp)
   if(pronouns.length===1&&/\b(?:I|me|my|mine)\b/i.test(b.en))refs.push({voice:pronouns[0],name:c.name,page:p.id,chapter:p.chapter})
 }
 return refs
}
export function recoverTurns(current,examples,known){
 const {id,chapter,cast,tracks,det:{blocks}}=current
 if(!cast||!tracks)return
 const lines=blocks.filter(b=>b.on&&!b.extra&&!editorial(b)&&b.jp)
 const editable=b=>!b.corrected&&!b.approved&&!known.has(b.index)&&!b.flags.includes('Conflicting speaker turns')
 // The reviewer may give a role on each line and omit it in its cast.
 // Require two detections in distinct frames and matching local context.
 for(let i=0;i<lines.length;){
   const role=lines[i].roleCandidate
   if(!role){i++;continue}
   let end=i+1
   while(end<lines.length&&lines[end].roleCandidate===role)end++
   const run=lines.slice(i,end)
   i=end
   const views=new Set(),hits=[]
   for(const b of run){
     const pair=candidates(b,tracks)
     if(!pair.length||pair[0].score<.75||pair[0].score-(pair[1]?.score||0)<.1)continue
     const best=pair[0]
     hits.push(best);views.add(panel(b,tracks.panels))
   }
   if(views.size<2||!hits.some(h=>h.score>=.88)||hits.some(h=>cast[h.i].name)||run.some(b=>!editable(b)||b.speaker&&!/^Character \d+$/.test(b.speaker)))continue
   for(const b of run){
     const pair=candidates(b,tracks)
     if(!pair.length||pair[0].score<.75||cast[pair[0].i].name)continue
     b.speaker=role;b.speakerEvidence='Repeated role and panel matches'
   }
 }
 // A monologue followed by a visibly attributed line from the same
 // reviewer role can use a corroborating first person form on another page.
 for(const frame of tracks.panels){
   const run=lines.filter(b=>panel(b,tracks.panels)===frame)
   if(run.length<2||run.some(b=>!editable(b)||b.speaker||!b.speakerSuggestion||b.addressee||/[?!？！「」『』]/.test(b.jp)||b.person?.speech>.25))continue
   if(!run.every(b=>b.speakerSuggestion===run[0].speakerSuggestion))continue
   const next=lines[lines.indexOf(run.at(-1))+1]
   if(!next?.speaker||next.speakerSuggestion!==run[0].speakerSuggestion||!next.speakerId||!cast.some(c=>c.name===next.speaker))continue
   const jp=run.map(b=>b.jp).join(' ')
   const pronouns=firstPerson(jp)
   if(pronouns.length!==1||/(?:俺|僕|私)(?:たち|達|ら)/.test(jp)||!run.some(b=>/\b(?:I|me|my|mine)\b/i.test(b.en)))continue
   const refs=examples.filter(t=>t.page!==id&&t.chapter===chapter&&t.voice===pronouns[0])
   if(!refs.length||!refs.every(t=>t.name===next.speaker))continue
   for(const b of run){
     b.speaker=next.speaker;b.speakerId=next.speakerId
     b.speakerEvidence='First person form, adjacent speaker and chapter example'
     b.voiceExample=refs[0].page
     if(b.person){b.regionSuggestion=b.person;delete b.person}
   }
 }
}

// A short form followed by an honorific is distinct from a full name.
// Require a previously printed full name and phonetic evidence in both languages.
export function shortAddresses(blocks,earlier,names,keep){
 const fold=s=>s.toLowerCase().replace(/shi/g,'si').replace(/chi/g,'ti').replace(/tsu/g,'tu')
 for(const b of blocks){
   if(!b.on||b.extra||b.corrected||b.approved||b.sourceEdited||b.truncated||!(b.ocrScore>=.95)||!b.en||!b.jp)continue
   const calls=[...b.jp.matchAll(/(?<![ァ-ヶー・])([ァ-ヶ]{2,6})(?:さん|くん|ちゃん|様|殿|君)/g)]
   if(calls.length!==1)continue
   const key=calls[0][1]
   if(Object.keys(names).some(k=>k&&(k.startsWith(key)||b.jp.includes(k))))continue
   const short=roman(key.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)))
   if(!short||short.length<4)continue
   const prefix=fold(short)
   const tokens=b.en.match(/(?<![\p{L}-])[A-Z][a-z]+(?![\p{L}])/gu)||[]
   const options=tokens.filter(w=>fold(w).startsWith(prefix))
   if(options.length!==1)continue
   const word=options[0],extra=fold(word).slice(prefix.length)
   if(!/^[a-z]{2,3}$/.test(extra)||!earlier.some(a=>a.jp?.includes(key)&&
     new RegExp(key+'[ァ-ヶ]{1,3}・[ァ-ヶー]{2,}').test(a.jp)&&
     a.en?.split(/\s+/).some(t=>fold(t).startsWith(prefix)&&fold(t).length>prefix.length)))continue
   b.nameBefore=word
   b.en=b.en.replace(new RegExp('\\b'+word+(keep?'':'(?:-san|-sama|-kun|-chan|-dono)?')+'\\b'),short)
 }
}

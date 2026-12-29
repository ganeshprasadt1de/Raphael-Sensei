// The reviewer can merge two sentences and shift later records by one
// even when all IDs are present. Require independent, unique matches.
export function guardReviewOrder(blocks,known=new Set(),glossary={}){
 const lines=blocks.filter(b=>b.proposal&&b.draft&&!b.extra)
 const key=t=>t.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
 const drafts=lines.map(b=>key(b.draft)),proposals=lines.map(b=>key(b.proposal))
 // A reviewer can finish a paused line by copying the entire next clause.
 // Keep both draft halves when the continuation is still printed unchanged.
 for(let i=0;i+1<blocks.length;i++){
   const a=blocks[i],b=blocks[i+1]
   if(!a.on||!b.on||a.extra||b.extra||a.literal||a.corrected||a.approved||
      !a.proposal||a.en!==a.proposal||!b.en||b.en!==b.proposal||b.en!==b.draft||
      !a.jp||!b.jp||a.jp===b.jp||!/(?:…|\.{2,}|。{3,})$/u.test(a.jp)||
      !a.draft||!/(?:…|\.{2,})$/u.test(a.draft)||!/[a-z]/i.test(a.draft)||
      /[ぁ-龯]/.test(a.draft)||! /^[a-z]/.test(b.en))continue
   const tail=key(b.en)
   if(tail.length<18||tail.split(' ').length<4||!key(a.en).endsWith(' '+tail)||
      key(a.draft).includes(tail)||Object.entries(glossary).some(([k,v])=>
        a.jp.includes(k)&&!a.draft.toLowerCase().includes(v.toLowerCase())))continue
   a.en=a.draft
   a.flags.push('Reviewer repeated the next clause')
 }
 for(const step of [1,-1]){
   const hits=[]
   for(let i=0;i<lines.length;i++){
     const v=proposals[i]
     if(v.length>=15&&v===drafts[i+step]&&v!==drafts[i]&&drafts.indexOf(v)===drafts.lastIndexOf(v))hits.push(i)
   }
   if(hits.length<2||hits.at(-1)-hits[0]>2*hits.length)continue
   const first=Math.min(hits[0],hits[0]+step),last=Math.max(hits.at(-1),hits.at(-1)+step)
   if(drafts.slice(first,last+1).some((v,i)=>v===proposals[first+i]&&v.length>=15))continue
   let lo=first,hi=last
   // Stop at the next correctly aligned draft. Include a repeated tail.
   const similar=(a,b)=>{
     const x=new Set(a.split(' ')),y=new Set(b.split(' '))
     return x.size>=4&&[...x].filter(w=>y.has(w)).length>=.75*Math.max(x.size,y.size)
   }
   if(step===1&&hi+1<lines.length&&similar(proposals[hi],proposals[hi+1]))hi++
   if(step===-1&&lo&&similar(proposals[lo],proposals[lo-1]))lo--
   for(let i=lo;i<=hi;i++){
     const b=lines[i]
     if(!b.on||b.literal||b.approved||b.corrected||b.en!==b.proposal||drafts[i]===proposals[i]||
        !/[a-z]/i.test(b.draft)||/[ぁ-龯]/.test(b.draft)||
        Object.entries(glossary).some(([k,v])=>b.jp.includes(k)&&!b.draft.toLowerCase().includes(v.toLowerCase())))continue
     b.en=b.draft
     if(!known.has(b.index)){delete b.speaker;delete b.roleCandidate}
     b.flags.push('Reviewer shifted dialogue')
   }
 }
}
// Compare titles across print variants without modifying OCR or glossary keys.
const oldForms={惡:'悪',國:'国',學:'学',體:'体',靈:'霊',劍:'剣',戰:'戦',龍:'竜',氣:'気',當:'当',將:'将',團:'団',會:'会',樂:'楽',眞:'真',獸:'獣',傳:'伝',實:'実',廣:'広'}
const normalize=s=>s.normalize('NFKC').replace(/[一-龯]/g,c=>oldForms[c]||c)
const titles=s=>normalize(s).match(/[一-龯]{1,6}(?:王|姫|帝|殿|長|将軍|公爵|侯爵|侯|卿|騎士)/g)||[]
const label=s=>(s.match(/\b[A-Z][a-z]+(?: [A-Z][a-z]+){1,4}\b/g)||[]).map(t=>t.replace(/^(?:The|That|Your|Our|His|Her|Their|Even) /,''))
export function keepTitle(b,history){
 const jp=titles(b.jp),english=label(b.en)
 if(jp.length!==1||english.length!==1)return
 const name=english[0],parts=name.split(' ')
 if(parts.length<3)return
 const prior=new Set()
 for(const a of history){
   if(!a.jp||!a.en||titles(a.jp).join()!==jp[0])continue
   const words=label(a.en)
   if(words.length!==1)continue
   const v=words[0].split(' ')
   if(v[0]===parts[0]&&v.at(-1)===parts.at(-1))prior.add(words[0])
 }
 if(prior.size!==1||prior.has(name))return
 const [chosen]=prior
 if(chosen.split(' ').length>=parts.length)return
 b.en=b.en.replace(name,chosen)
 b.flags.push('Inferred title')
}
// A named technique can be introduced alone, then reused inside a
// sentence. If review replaced it with a pronoun, keep the marked draft
// and use the unambiguous series wording. Never import another book's data.
export function keepNamedTerm(b,history){
 if(!b.draft||!b.proposal||!/\b(?:this|that|it)\b/i.test(b.en))return
 const jp=[...b.jp.matchAll(/【([^【】]{2,18})】/g)]
 const draft=[...b.draft.matchAll(/【([a-z][a-z' -]{1,60})】/ig)]
 if(jp.length!==1||draft.length!==1)return
 const earlier=history.filter(a=>a.jp===jp[0][1]&&a.en).map(a=>a.en.replace(/[!?.…]+$/,''))
 const terms=[...new Set(earlier)]
 if(terms.length!==1||!/^[A-Z][a-zA-Z'-]*(?: [A-Z][a-zA-Z'-]*){0,4}$/.test(terms[0]))return
 if([draft[0][1],terms[0]].some(t=>b.en.toLowerCase().includes(t.toLowerCase())))return
 if(/[0-9]/.test(b.en)&&b.en.match(/\d+/g).some(n=>!b.draft.includes(n)))return
 b.en=b.draft.replace(draft[0][0],terms[0])
 b.flags.push('Restored named term')
}
export function keepObject(prev,b){
 // Do not accept a rewrite that dropped the only reference to a plural
 // object while making the conditional passive. Retain the fuller draft.
 if(!prev||!b.draft||!/(?:たち|達|全員|皆|群れ|全部|すべて)/.test(prev.jp)||!/させ(?:られ|る|た|ない)/.test(b.jp))return
 const verb=b.en.match(/\b(revive|resurrect|restore|reanimate|regenerate)[!.?…]*$/i)
 if(verb&&/^if \w+(?:ed|en)\b/i.test(b.en)&&!(/\bthem\b/i.test(b.en))&&
   /^if .+\bthem\b[^,]*,/i.test(b.draft)&&b.draft.toLowerCase().includes(verb[1].toLowerCase())){
   b.en=b.draft
   b.flags.push('Reviewer lost object')
 }
}
export function naturalPhrasing(b){
 // A sentence ending conjunction after an ellipsis can become one Latin letter.
 if(/^(?:\.{2,}|…)が[.…]*$/.test(b.jp)&&/^[.…]+g[.…]*$/i.test(b.en))b.en='...but...'
 // The model sometimes uses Markdown for emphasis. Preserve literal stars in the source.
 if(!/[*＊]/u.test(b.jp))b.en=b.en.replace(/(?<![\w*])(\*{1,2})([A-Za-z][^*\n]{0,80}?)\1(?![\w*])/g,'$2')
 if(/^[●◆■○◇]/u.test(b.jp))b.en=b.en.replace(/^[●◆■○◇]\s*/u,'').replace(/(?:\.{3}|…)\s+\.$/,'...')
 if(/^[一-龯]{2,6}(?:殿|閣下)/.test(b.jp))
   b.en=b.en.replace(/^Your Excellency[,]? the (Chancellor|Prime Minister|Governor|General|Duke|Minister)(?=,)/i,'$1')
   // Use English aspect for perception verbs and keep additive particles
   // with the clause when a name is a direct address.
   if(/[聞聴]こえ/.test(b.jp))b.en=b.en.replace(/\b(I|we|you|they)(?:['’]m|['’]re| am| are) hearing (you|him|her|it|them)([a-z])\3+(?=[!?., ]|$)/gi,'$1 can hear $2')
   if(/も/.test(b.jp))b.en=b.en.replace(/^(Thanks? for [^,]+|Good (?:work|job)|Well done), ([A-Z][a-z]+) too([.!]*)$/,'$1 too, $2$3')

 // Keep interruptions, ranges and compounds intact. Separate a parenthesis
 // or a short conversational lead-in so the letterer can wrap its words.
 b.en=b.en.replace(/([a-z])\u2014((?:including|even|especially|like|such as)\b[^\u2014.!?]+)\u2014(?=[a-z])/gi,'$1, $2, ')
   .replace(/^(yes|no|yeah|nope|okay|sure|well)\u2014(?=[A-Za-z])/i,'$1, ')
   .replace(/([a-z])\u2014(?=[a-z]{3,}ing\b)/g,'$1, ')
 // Avoid treating an agent's intent as a definition of a word.
 if(/「[^「」]{1,10}」の(?:真意|意図|狙い)/.test(b.jp)&&!/(?:言葉|発言|台詞|意味|文字|文言)/.test(b.jp)){
   b.en=b.en.replace(/\b(?:the )?(?:real|true|actual) meaning of [‘'"“]([A-Za-z]+(?: [A-Za-z]+){0,2})([,.;]?)['’”"]/gi,(_,name,mark)=>{
     b.flags.push('Check implied agent')
     return 'what '+name.replace(/\b[a-z]/g,c=>c.toUpperCase())+' is after'+mark
   })
 }
 if(/灰に/.test(b.jp))b.en=b.en.replace(/\b(to|into) (?:proper|thorough|complete) (?:ashes|ash)\b/gi,'$1 ash')
 if(/魔法/.test(b.jp))b.en=b.en.replace(/\ba magic (that|which)\b/gi,'a spell $1')
 if(/一筋縄/.test(b.jp))b.en=b.en.replace(/\b(?:definitely true|certain) that (\S+) is no easy (?:threat|opponent)/gi,'clear that $1 is no pushover')
}
export function bridge(prev,b){
 if(!prev||!b||prev.speaker&&b.speaker&&prev.speaker!==b.speaker)return
 // A single repeated kana in a small adjoining lobe is a false start.
 if(/^[ぁ-んァ-ヶ]$/.test(prev.jp)&&b.jp.startsWith(prev.jp)&&b.jp.length>=3&&
    prev.h<=prev.w*1.6&&prev.h<=b.h*.4&&Math.abs(prev.x-b.x)<=1.5*Math.max(prev.w,b.w)&&
    b.y>=prev.y+prev.h&&b.y-prev.y-prev.h<=2*prev.h&&/^[A-Za-z]{2}/.test(b.en)){
   const onset=b.en.match(/^(?:ch|sh|th|ph|[a-z])/i)[0]
   prev.en=onset[0].toUpperCase()+onset.slice(1).toLowerCase()+'...'
 }
 // A stranded object and the imperative that follows are one utterance.
 const demonstrative=prev.jp.match(/^(これ|それ|あれ)を[.…。]*$/)?.[1]
 const verb=b.en.match(/^(?:please )?(use|take|read|open|eat|drink|wear|hold|keep|carry|try|bring|hide|buy|watch|grab|catch|throw|destroy|protect|save|return|give|send|bring back) (this|that|it)[!.…]*$/i)
 if(demonstrative&&verb&&/なさい|てくれ|ください|てね/.test(b.jp)&&/^(?:this|that)[. …]*$/i.test(prev.en)){
   const word=prev.en.match(/^[a-z]+/i)[0].toLowerCase()
   if(verb[2].toLowerCase()!==word&&verb[2].toLowerCase()!=='it')return
   prev.en=word[0].toUpperCase()+word.slice(1)+'...'
   b.en='...'+b.en.replace(/\b(this|that)\b/i,'it').replace(/^[A-Z]/,c=>c.toLowerCase()).replace(/[.…]*$/,'').replace(/([^!])$/,'$1.')
 }
 // Require a plural antecedent in both languages and a missing direct
 // object. In a causative the affected group differs from the subject.
 if(/(?:たち|達|ら|全員|皆|群れ|全部|すべて)/.test(prev.jp)&&/させ(?:られ|る|た|ない)/.test(b.jp)&&
   /\b(?!with\b|without\b|by\b|from\b|for\b|to\b|about\b|near\b|of\b|on\b|at\b)\w+ them\b.+\b(?:can’t|can't|cannot|won’t|won't|unable to|able to)\b/i.test(b.en)){
   b.en=b.en.replace(/\b(revive|resurrect|restore|reanimate|regenerate)(?=\s+(?:(?:so|as|that) )?(?:easily|quickly)[.!?,…]|[.!?…]$)/i,'$1 them')
 }
}

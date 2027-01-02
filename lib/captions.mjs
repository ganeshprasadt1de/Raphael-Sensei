import {createCanvas} from '@napi-rs/canvas'
import {focusRead} from './focus.mjs'
import {overlap} from './vision.mjs'
export const motion={
 'むにっ':'SQUISH','むにゅ':'SQUISH','むにゅっ':'SQUISH','ぷにっ':'SQUISH',
 'ぎゅっ':'SQUEEZE','きゅっ':'SQUEEZE','ぎゅう':'SQUEEZE','ぎゅー':'SQUEEZE',
 'どきっ':'THUMP','どん':'BOOM','ばん':'BANG','ぱちぱち':'CLAP','がしゃん':'CRASH',
 'かちっ':'CLICK','がちゃん':'CLANG','ぴっ':'BEEP','ごくっ':'GULP','はぁ':'SIGH',
 'がたっ':'CLATTER','ぱっ':'FLASH','ぴょん':'HOP','ぽん':'POP','ぽたっ':'DRIP',
 'ざっ':'STEP','ひゅっ':'WHOOSH','しゅっ':'WHOOSH','びゅん':'WHOOSH','ふわっ':'LIFT','すぽーん':'POP','すぽん':'POP','がしっ':'GRAB','がし':'GRAB'
}
export function identifyEffect(raw){
 const pair=raw.trim().match(/^([ぁ-んァ-ヶー]+)[!！。]*\s*\|\s*([a-z]+)[!.]*$/i)
 if(!pair)return
 const k=pair[1].replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
 if(motion[k]===pair[2].toUpperCase())return motion[k]
}
const closePrompt='What Japanese text is drawn prominently across this manga crop? If none, reply NONE. Read only the largest letters. Reply with a single line of Japanese followed by one English sound effect. Use the format Japanese|English. No explanation, no romanization.'
const scenePrompt='Study the center of this manga crop. Localize the large stylized Japanese sound effect into ONE expressive English sound based on the action and kana. Ignore dialogue. Answer only kana|sound or NONE.'
const kanaPrompt='中央の大きな手描きの効果音を正確に読み取ってください。吹き出し内のセリフは無視して、日本語の擬音語だけを書いてください。なければ NONE。'
const actionPrompt='Read the large hand-drawn effect in the center of this manga crop, ignoring dialogue. Identify the physical action and localize the sound. Use NONE for no visible effect. Format: kana|action|English sound. No commentary.'
function kana(raw){
 const s=raw.trim().match(/^[「『]?([ぁ-んァ-ヶー]+)[!！。]*[」』]?(?:\s*\|[^\n]+)?$/)
 return s?.[1].replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
}
export function agreeEffect(first,second,third=''){
 const a=kana(first),b=kana(second)
 if(!a||!b)return
 if(a===b)return motion[a]
 const [k,action,en,...rest]=third.trim().split('|')
 if(!action||!en||rest.length||![a,b].includes(kana(k)))return
 return identifyEffect(k+'|'+en)
}
function crop(page,b,scale,n,pad=0){
 const d=Math.round(Math.max(b.w,b.h)*scale),w=b.w+2*d,h=b.h+2*d
 const c=createCanvas(n,n),g=c.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,n,n)
 const r=(n-pad)/Math.max(w,h)
 g.drawImage(page,b.x-d,b.y-d,w,h,(n-w*r)/2,(n-h*r)/2,w*r,h*r)
 return c
}
// An impact repeated across many strokes has no reliable kana count.
// Require the full page to corroborate its position and sound as well.
const impactPrompt='Read only the large stylized Japanese sound effects in the artwork. Ignore printed dialogue and use the action to localize each effect into a short English comic sound. Reply NONE if absent. Respond with one line per effect. Format: location|Japanese|English sound|action. No commentary.'
const repeated=s=>/^(が|ば|ど|ざ|ご|だ)\1{2,}$/.exec(kana(s)||'')?.[1]
export function impact(first,second,scene,x,y){
 const k=repeated(first)
 if(!k||k!==repeated(second))return
 const place=(y<.34?'top':y>.66?'bottom':'middle')+' '+(x<.34?'left':x>.66?'right':'center')
 const matches=scene.split(/\r?\n/).map(row=>row.split('|').map(s=>s.trim())).filter(([p,jp,en,action])=>
   p.toLowerCase()===place&&repeated(jp)===k&&action&&/^(?:crack|crash|bang|rumble|boom|rattle|thud|thump|clatter|grind|roar)!?$/i.test(en))
 if(matches.length===1)return matches[0][2].toUpperCase().replace(/!?$/,'!')
}
const detailPrompt='この漫画の中央にある一番大きな手描きの擬音・擬態語をひらがなで正確に書き起こしてください。濁点や小さい「っ」も含めてください。効果音が見えない場合はNONEとだけ答えてください。説明不要。'
function detail(page,b,scale){
 const d=Math.round(Math.max(b.w,b.h)*scale),w=b.w+2*d,h=b.h+2*d,r=680/Math.max(w,h)
 const canvas=createCanvas(Math.round(w*r),Math.round(h*r))
 canvas.getContext('2d').drawImage(page,b.x-d,b.y-d,w,h,0,0,canvas.width,canvas.height)
 return canvas
}
export function corroborated(readings){
 const keys=readings.map(kana).filter(Boolean)
 const exact=[...new Set(keys.filter(k=>motion[k]&&keys.filter(x=>x===k).length>=3))]
 if(exact.length===1)return motion[exact[0]]
 // Two readings differ only in a voicing mark. Require another crop
 // to reproduce the voiced stem. A competing dictionary entry vetoes it.
 const possible=[...new Set(keys.filter(k=>motion[k]))]
 if(possible.length!==1)return
 const k=possible[0],plain=s=>s.normalize('NFD').replace(/[\u3099\u309a]/g,'')
 if(k.length>=2&&keys.some(x=>x!==k&&plain(x)===plain(k))&&keys.some(x=>x.startsWith(k)&&/^[ゃゅょ]?っ$/.test(x.slice(k.length))))return motion[k]
}
export function captionSize(b,area){
 return b.w*b.h>=.005*area||b.w*b.h>=.003*area&&b.ocrScore<.84
}
export async function captions(page,blocks,story,id,opts){
 if(!opts.autoEffects||!opts.session||opts.session.disabled)return
 const area=page.width*page.height
 const chosen=blocks.filter(b=>b.extra&&!b.verticalParts&&!b.lightOutline&&!b.fragment&&!b.on&&!b.corrected&&!b.layout&&
   captionSize(b,area)&&
   !blocks.some(a=>a.on&&overlap(a,b))).sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,6)
 for(const b of chosen){
   if(blocks.some(a=>a.on&&overlap(a,b)))continue
   // The final location check requires a matching motion from the
   // independent views in these cases. No new caption can supply it.
   const needsMotion=(!b.inkBox&&b.ocrScore<.8)||/(.)(?:\1){4}/.test(b.jp)
   if(b.h>7*b.w&&/[一-龯]/.test(b.jp)||
      needsMotion&&!b.effectViews?.some(v=>motion[kana(v.raw)])||
      b.inkBox&&blocks.some(a=>a.on&&overlap(a,b.inkBox))){
     if(!b.flags.includes('Unconfirmed effect location'))b.flags.push('Unconfirmed effect location')
     if(opts.cropStats)opts.cropStats.skipped++
     continue
   }
   const readings=[]
   const ask=async(c,tag,prompt)=>{
     const {raw}=await focusRead(c,story,[id,b.x,b.y,b.w,b.h,tag],opts,prompt)
     readings.push(raw)
     return raw
   }
   try{
     let en
     if(b.w*b.h>=.005*area){
       const tight=await ask(crop(page,b,.23,520,5),'crop1',closePrompt)
       // Wider views cannot override printed text in the local crop.
       if(/[一-龯].*[一-龯]/.test(tight.split('|')[0])){
         b.flags.push('Unconfirmed effect location')
         if(opts.cropStats)opts.cropStats.skipped++
         continue
       }
       en=identifyEffect(tight)
     }
     if(!en){
       const wide=crop(page,b,.9,672)
       const a=await ask(wide,'context1',scenePrompt)
       if(!kana(a))continue
       const c=await ask(wide,'context1',kanaPrompt)
       en=agreeEffect(a,c)
       if(!en&&repeated(a)&&repeated(a)===repeated(c)){
         const scene=await focusRead(page,story,id,opts,impactPrompt)
         readings.push(scene.raw)
         en=impact(a,c,scene.raw,(b.x+b.w/2)/page.width,(b.y+b.h/2)/page.height)
       }
       if(!en&&kana(a)!==kana(c)&&[kana(a),kana(c)].some(k=>motion[k])){
         en=agreeEffect(a,c,await ask(crop(page,b,.36,700),'action1',actionPrompt))
         if(!en){
           const mid=await ask(detail(page,b,.52),'detail-mid',detailPrompt)
           const far=await ask(detail(page,b,1.15),'detail-far',detailPrompt)
           en=corroborated([a,c,mid,far])
         }
       }
     }
     if(!en)continue
     // A caption, speed line or partial glyph can look like a short
     // sound when the wider frame is shown. Require local evidence.
     if(!b.inkBox&&b.ocrScore<.8&&!b.effectViews?.some(v=>motion[kana(v.raw)]===en)||
        /(.)(?:\1){4}/.test(b.jp)&&!b.effectViews?.some(v=>motion[kana(v.raw)]===en)){
       b.flags.push('Unconfirmed effect location');continue
     }
     // A wide crop can read an entire word even when the mask covers
     // only its first glyph. Independent tight readings must support it.
     const close=b.effectViews?.map(v=>kana(v.raw)).filter(Boolean)||[]
     const wide=readings.map(kana).filter(k=>k&&motion[k]===en)
     if(close.length>=3&&wide.length&&!close.some(k=>wide.includes(k))&&
        close.every(k=>k.replace(/っ+$/,'').length<Math.min(...wide.map(t=>t.length)))){
       b.flags.push('Incomplete effect mask');continue
     }
     // Send corroborated effects through the same restoration and proof
     // stages as dialogue. A caption beside the source leaves duplicate text.
     if(b.inkBox&&blocks.some(a=>a.on&&overlap(a,b.inkBox)))continue
     b.effectEvidence=readings.join('\n');b.on=true;b.en=en
     b.flags.push('Check effect')
   }catch(e){
     b.flags.push('Effect review failed')
     console.warn('Effect review failed',e.message)
     await opts.session.close()
     break
   }finally{if(readings.length)b.effectReadings=readings}
 }
}

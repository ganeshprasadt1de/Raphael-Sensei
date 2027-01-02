import {captionSize} from './captions.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {createHash} from 'node:crypto'
import {focusRead,focusBatch} from './focus.mjs'
import {overlap,expand} from './vision.mjs'
import {outlines,effectCrop} from './outlines.mjs'
import {compose} from './compose.mjs'

import {sounds,normalizeReading} from './effects.mjs'
export {normalizeReading} from './effects.mjs'
function view(page,b,n,angle,pad,clip){
 const c=createCanvas(n,n),g=c.getContext('2d')
 g.fillStyle='white';g.fillRect(0,0,n,n)
 g.translate(n/2,n/2);g.rotate(angle*Math.PI/180)
 const k=n/(Math.max(b.w,b.h)*(1+2*pad))
 g.scale(k,k)
 if(clip){
   const {x,y,w,h}=clip
   g.drawImage(page,x,y,w,h,x-b.x-b.w/2,y-b.y-b.h/2,w,h)
 }else g.drawImage(page,-b.x-b.w/2,-b.y-b.h/2)
 return c
}
const read='Read the Japanese manga sound or exclamation in the center. Include voicing marks and small kana. Return Japanese text alone.'
const verticalPrompt='Read the vertical handwritten Japanese sound in the center from top to bottom. Include all separated kana. Translate it as a short English comic sound. Reply only kana|English or NONE if unclear.'
function verticalVote(raw){
 const pair=raw.trim().match(/^([ぁ-んァ-ヶー]+)(?:\s*\|\s*|\r?\n)([a-z]{2,12}[!?]?)$/i)
 if(!pair||/^none$/i.test(pair[2]))return
 return {jp:normalizeReading(pair[1]),en:pair[2].toUpperCase()}
}
export function effectConsensus(readings,dictionary){
   const votes=readings.slice(),original=votes[0]
   // A narrow crop can expose only one beat of a repeated sound.
   if(votes.filter(v=>v==='doubleImpact').length>=2)
     for(let i=0;i<votes.length;i++)if(votes[i]==='どん')votes[i]='doubleImpact'
   if(original&&dictionary[original]){
     for(let i=0;i<votes.length;i++){
       const v=votes[i]
       if(v&&dictionary[v]===dictionary[original]&&v.replace(/っ$/,'')===original.replace(/っ$/,''))votes[i]=original
     }
   }
   const matches=[...new Set(votes.filter(k=>dictionary[k]&&votes.filter(s=>s===k).length>=2))]
   const word=matches.length===1&&!votes.some(k=>k&&k!==matches[0]&&(dictionary[k]||votes.filter(v=>v===k).length>=2))?matches[0]:undefined
   return {word,votes}
}

export function needsEffectCrop(votes,dictionary){
   const singletons=votes.filter((k,i)=>dictionary[k]&&votes.indexOf(k)===i&&votes.lastIndexOf(k)===i)
   if(!singletons.length)return false
   // A dictionary source also uses individual votes during OCR verification.
   if(dictionary[votes[0]])return true
   const {word}=effectConsensus(votes,dictionary)
   return singletons.some(k=>effectConsensus([...votes,k],dictionary).word!==word)
}

export async function inspectEffects(page,blocks,story,id,opts,motion){
 if(!opts.autoEffects||!opts.session||opts.session.disabled)return
 const dictionary={...sounds,...motion}
 const area=page.width*page.height
 outlines(page,blocks)
 const audio=blocks.some(b=>!b.extra&&/通信|受信|送信|電話|無線|通話|スピーカー|マイク|ラジオ/.test(b.jp))
 const keyOf=(raw,b)=>{
   const first=raw.trim().split(/\r?\n/)[0].normalize('NFKC')
   if(b.inkBox&&/^(?:ド[ゥュ]?ン[!。.・…]*){2}$/.test(first))return 'doubleImpact'
   const s=normalizeReading(first)
   if(!s)return
   if(audio&&/^[かがぐゔ][ぁぅっーかがぐゔ]*$/.test(s)&&
      (b.voicing||/^[ガが]/.test(b.jp)||/^[ぐゔ]/.test(s)))return 'static'
   if(s==='ぴぃ'||s==='ぴっ')return 'ぴー'
   if(/^え+[ぇっ]*$/.test(s)&&/[?？]/.test(raw))return 'えっ'
   return s
 }
 dictionary.static='KZZT'
 dictionary.doubleImpact='THUMP THUMP'
 const candidates=blocks.filter(b=>b.extra&&!b.corrected&&!b.approved&&!b.fragment&&!b.sourceEdited&&!b.layout&&!b.truncated&&
   (b.on||b.inkBox||dictionary[keyOf(b.jp,b)]||b.w*b.h>=.003*area||audio&&b.h>2*b.w&&b.w*b.h>=.001*area&&!/[一-龯]/.test(b.jp))&&
   !blocks.some(a=>a!==b&&a.on&&(b.islands||[b]).some(t=>overlap(a,t))))
 candidates.sort((a,b)=>Number(!!dictionary[normalizeReading(b.jp)])-Number(!!dictionary[normalizeReading(a.jp)])||b.w*b.h-a.w*a.h)
 for(const b of candidates.slice(0,8)){
   const original=keyOf(b.jp,b),region=b.inkBox||b
   if(b.on&&!dictionary[original])continue
   if(b.verticalParts){
     // Keep the aspect ratio and surrounding art. A tight square can clip
     // the first glyph and distort the relative size of small kana.
     const views=[.16,.37].map(f=>{
       const pad=Math.round(f*b.h),w=b.w+2*pad,h=b.h+2*pad
       const c=createCanvas(Math.round(w*512/h),512)
       c.getContext('2d').drawImage(page,b.x-pad,b.y-pad,w,h,0,0,c.width,c.height)
       return [c,[id,b.x,b.y,b.w,b.h,pad,512]]
     })
     const results=await focusBatch(views,story,opts,verticalPrompt)
     b.effectViews=results.map(({raw})=>({raw}))
     const [a,c]=results.map(r=>verticalVote(r.raw))
     const source=normalizeReading(b.jp)
     if(!a?.jp||!source||a.jp!==c?.jp||a.en!==c.en||a.jp.length<b.verticalParts||
        a.jp[0]!==source[0]||a.jp.at(-1)!==source.at(-1)||b.ocrScore<.7)continue
     const center=b.islands.reduce((s,t)=>s+t.x+t.w/2,0)/b.islands.length
     const width=Math.min(...b.islands.map(t=>t.w))
     const area={x:Math.round(center-width/2),y:b.y,w:width,h:b.h}
     if(blocks.some(t=>t!==b&&t.on&&overlap(t,area)))continue
     b.effectColumn=area
     b.effectKana=a.jp
     b.en=dictionary[a.jp]||a.en
     b.on=true
     continue
   }
   let votes=[original]
   const views=[]
   const clip=effectCrop(page,b,blocks)
   const {x,y,w,h}=region
   // The stop condition needs at least two surrounding views.
   const initial=await focusBatch([
     ...[0,12].map(angle=>[view(page,region,448,angle,.09),[id,region,448,angle,.09]])
   ],story,opts,read)
   // Keep the surroundings in the recognition pass. A tight view can
   // lose meaning or turn one syllable into a repeated sound.
   for(const [size,angle,pad] of [[448,0,.09],[448,12,.09],[448,-12,.09],[640,0,.32]]){
     const {raw}=initial.shift()??await focusRead(view(page,region,size,angle,pad),story,[id,region,size,angle,pad],opts,read)
     views.push({size,angle,pad,raw});votes.push(keyOf(raw,b))
     // Two identical unknown readings veto every later dictionary vote.
     // Keep every view when the caption stage can still use its evidence.
     if(views.length>=2&&!dictionary[original]&&(b.lightOutline||!captionSize(b,area))&&
        votes.some((v,i)=>v&&!dictionary[v]&&votes.indexOf(v)<i))break
     if(views.length>=2&&votes.at(-1)===votes.at(-2)&&dictionary[votes.at(-1)])break
   }
   b.effectCrop=clip
   b.effectViews=views
   // A tight view can only corroborate an existing dictionary vote.
   // A close crop can only duplicate an existing vote. It has no
   // deciding power when every dictionary vote already has a pair.
   if(needsEffectCrop(votes,dictionary)){
     const close=await focusRead(view(page,region,448,0,.09,clip),story,[id,{x,y,w,h},clip,448,0,.09],opts,read)
     b.effectClose=close.raw
     const local=keyOf(close.raw,b)
     if(local&&dictionary[local]&&votes.includes(local))votes.push(local)
   }
   const result=effectConsensus(votes,dictionary)
   votes=result.votes
   const word=result.word
   if(!word){
     b.on=false
     // A rotated view can confuse dakuten and handakuten. Require
     // agreement across native OCR margins and a separate visual read.
     if(original&&dictionary[original]&&opts.visionEngine&&
        (b.inkBox||b.ocrScore>.95)&&!b.lightOutline&&
        !votes.some(k=>dictionary[k]&&dictionary[k]!==dictionary[original])&&
        (original==='じー'||votes.slice(1).includes(original))){
       const pad=Math.max(2,Math.round(Math.min(b.w,b.h)*.04))
       const crops=[-1,1,2].map(n=>expand(b,pad*n,page.width,page.height))
       if(crops.every(c=>Math.min(c.w,c.h)>8)){
         await opts.visionEngine.ocr(page,crops)
         b.effectOCR=crops
         const same=c=>!c.truncated&&dictionary[keyOf(c.jp,b)]===dictionary[original]
         if(crops.every(same)&&Math.min(...crops.map(c=>c.ocrScore))>(b.inkBox?.w ? .5 : .94)&&
            !blocks.some(a=>a!==b&&a.on&&overlap(a,region))){
           b.en=story.fx?.[b.jp]||dictionary[original]
           b.on=true;b.effectKana=original;b.flags.push('Check effect reading')
           continue
         }
       }
     }
     // Very small handwritten kana can be clearer at their native
     // scale. Check the original classifier at two different margins.
     if(!b.inkBox&&b.ocrScore>.95&&dictionary[original]&&original!=='えっ'&&
        b.w*b.h<.003*area&&opts.visionEngine){
       const crops=[.045,.10].map(f=>expand(b,Math.max(1,Math.round(f*Math.min(b.w,b.h))),page.width,page.height))
       await opts.visionEngine.ocr(page,crops)
       b.effectOCR=crops
       if(crops.every(c=>!c.truncated&&c.ocrScore>.95&&keyOf(c.jp,b)===original)){
         b.en=story.fx?.[b.jp]||dictionary[original]
         b.on=true;b.effectKana=original;b.flags.push('Check effect reading')
       }
     }
     continue
   }
   // Rotating the same fragment is weak evidence for a one syllable
   // reading. Demand agreement from the separate OCR engine.
   if(/^[ぁ-ん][っー]?$/.test(word)&&word!=='えっ'&&word!=='ぴー'&&
      (original!==word||b.ocrScore<.84)){
     b.on=false;b.flags.push('Unconfirmed short effect');continue
   }
   if(word.length%2===0&&word.slice(0,word.length/2)===word.slice(word.length/2)&&
      original&&original!==word&&b.ocrScore>.8){
     b.on=false;b.flags.push('Check repeated sound');continue
   }
   if(b.lightOutline&&original!==word){
     b.on=false;b.flags.push('Unconfirmed white lettering');continue
   }
   b.effectKana=word
   b.en=story.fx?.[b.jp]||dictionary[b.effectKana]
   if(!story.fx?.[b.jp]&&b.effectKana==='static'&&b.voicing)b.en='KRK...'
   if(b.effectKana==='えっ'&&!b.inkBox){b.on=false;continue}
   if(b.inkBox&&blocks.some(a=>a!==b&&a.on&&overlap(a,b.inkBox)&&b.inkPixels.some(i=>i%page.width>=a.x&&i%page.width<a.x+a.w&&(i/page.width|0)>=a.y&&(i/page.width|0)<a.y+a.h))){b.on=false;continue}
   b.on=true
 }
}
export async function proofEffects(page,bg,blocks,story,id,opts,strokes){
 if(!opts.autoEffects||!opts.session||opts.session.disabled)return
 for(const b of blocks.filter(b=>b.on&&(b.extra||b.sound)&&!b.corrected&&!b.manual)){
   const originalBox=b.box,original={...b}
   let accepted=false
   const trials=b.extra&&!b.layout&&b.w>=b.h*.65?[0,1,2]:[0,1]
   for(const pass of trials){
    if(pass===1&&(!b.effectProof||!b.effectProof.endsWith('|OK')))continue
    if(pass===2){
      b.angle=-12
      b.box={...originalBox,w:originalBox.w*.9,h:originalBox.h*.72}
    }
    try{
     const sample=blocks.map(a=>({...a,flags:[]}))
     const result=compose(page,bg,sample,strokes)
     const draw=sample[blocks.indexOf(b)]
     if(draw.flags.length||!draw.fontPx){b.effectLayoutWarnings=draw.flags;continue}
     const r=originalBox,d=Math.max(b.w,b.h,Math.abs(b.x+b.w/2-r.x)*2+r.w,Math.abs(b.y+b.h/2-r.y)*2+r.h)
     const frame=b.inkBox||{x:b.x+(b.w-d)/2,y:b.y+(b.h-d)/2,w:d,h:d}
     const c=createCanvas(896,448),g=c.getContext('2d')
     g.drawImage(view(page,frame,448,0,pass===2 ? .95 : .32),0,0)
     if(pass===1){
       // The reviewer may transcribe neighboring dialogue in the
       // context frame. Recheck only the actual lettering, upright.
       const {x,y,w,h}=b.box
       g.save()
       g.fillStyle='white';g.fillRect(448,0,448,448)
       g.translate(672,224)
       const scale=400/Math.max(w,h)
       g.scale(scale,scale)
       g.beginPath();g.rect(-w*.54,-h*.54,w*1.08,h*1.08);g.clip()
       g.rotate(-b.angle*Math.PI/180)
       g.drawImage(result,-x,-y)
       g.restore()
     }else g.drawImage(view(result,frame,448,-b.angle,.32),448,0)
     const key=createHash('sha256').update(c.toBuffer('image/png')).digest('hex')
     const context=b.effectKana==='static'?'This page includes audio transmission. Check whether the translation sounds like a brief interruption or crackle in the audio. ':''
     const prompt=context+'Left: original Japanese. Right: translated crop, possibly rotated. Transcribe the English sound from the right, then check whether the meaning fits the original and the lettering is clear with intact art. Reply in the format WORD|OK or WORD|BAD.'
     const {raw}=await focusRead(c,story,[id,'proof',key],opts,prompt)
     b.effectProof=raw
     const norm=s=>s.toUpperCase().replace(/[\s.!]+/g,'')
     if(/\|OK$/i.test(raw.trim())&&norm(raw.split('|')[0])===norm(b.en)){accepted=true;break}
     continue
    }catch{b.flags.push('Effect proof unavailable')}
    b.on=false;break
   }
   if(!accepted){
     for(const k of Object.keys(b))if(!(k in original)&&k!=='effectProof')delete b[k]
     Object.assign(b,original,{on:false})
     if(!b.flags.some(f=>f.startsWith('Effect proof')))b.flags.push(b.effectProof?'Effect proof failed':'Effect did not fit')
   }
 }
}

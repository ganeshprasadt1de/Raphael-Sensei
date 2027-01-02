import {expand} from './vision.mjs'
// Reproduce the original detection order for edits from earlier versions.
export const readingVersion=edit=>!edit||edit.readingVersion===2?2:1
function distance(a,b){
 let row=Array.from({length:b.length+1},(_,i)=>i)
 for(const c of a){
   const next=[row[0]+1]
   for(let i=0;i<b.length;i++)next.push(Math.min(row[i+1]+1,next[i]+1,row[i]+(c===b[i]?0:1)))
   row=next
 }
 return row[b.length]
}
// Measure the ink separately in each column. Joined balloons often have
// different top and bottom baselines with only a narrow shared middle.
export function verticalBounds(b,D){
 const {s,ox,oy,seg}=D
 let top=Infinity,bottom=-1
 for(let y=b.y;y<b.y+b.h;y+=2){
   const off=Math.floor(y*s+oy)*1024
   let ink=0
   for(let x=b.x;x<b.x+b.w;x+=2)if(seg[off+Math.floor(x*s+ox)]>.39)ink++
   if(ink>=3){top=Math.min(top,y);bottom=y}
 }
 if(bottom<=top)return b
 const y=Math.max(b.y,top-5)
 return {...b,y,h:Math.min(b.y+b.h,bottom+6)-y}
}
export function splitEvidence(b,right,left,D){
 if(right.truncated||left.truncated||Math.min(right.ocrScore,left.ocrScore)<.965||
    right.jp+left.jp!==b.jp||Math.min(right.jp.length,left.jp.length)<5)return
 const r=verticalBounds(right,D),l=verticalBounds(left,D)
 if(l.y-r.y<b.h*.17||l.y+l.h-r.y-r.h<b.h*.17||Math.min(l.h,r.h)<b.h*.25)return
 return [r,l].map(x=>({...b,...x,splitSource:b.jp}))
}
export function continuation(a,b){
 return a&&b&&!a.extra&&!b.extra&&a.joined&&b.joined&&a.h>4*a.w&&b.h>2*b.w&&
   Math.abs(a.x+a.w/2-b.x-b.w/2)<.24*a.w&&b.y>=a.y+a.h&&b.y-a.y-a.h<1.6*a.w&&
   /[ァ-ヶ][ー]+$/.test(a.jp)&&/^ー+[ンッ]+[!?！？”!]+$/.test(b.jp)
}
// Furigana can confuse a long column even when most of the transcription
// agrees. Validate the beginning and the end independently at different scales.
export function reconcileColumns(b,full,tails){
 const text=r=>r.jp.replace(/。$/,'')
 if(tails.some(t=>t.truncated||t.ocrScore<.95||text(t)!==text(tails[0])))return
 const last=text(tails[0]),base=text(b)
 if(last.length<7||last.length>base.length*.55||distance(last,base.slice(-last.length))!==1)return
 if(full.some(t=>t.truncated||t.ocrScore<b.ocrScore||text(t).length!==base.length))return
 const first=text(full[0]).slice(0,-last.length)
 if(full.some(t=>!text(t).startsWith(first))||distance(first,base.slice(0,-last.length))>1)return
 const joined=first+last
 if(!/^[一-龯ぁ-んァ-ヶー]+$/.test([...joined].filter((c,i)=>c!==base[i]).join('')))return
 return joined+b.jp.slice(base.length)
}
// Compare the uncertain ending across the existing crops. Require agreement
// on every preceding character and two stronger readings of the same ending.
export function punctuationConsensus(b,variants){
 if(!(b.endScore<.96)||b.sourceEdited||b.approved||b.corrected||b.truncated||b.h<=b.w)return
 const suffix=b.jp.match(/(\p{P})\1+$/u)?.[0]
 if(!suffix||/[!?！？。.…]/u.test(suffix))return
 const stem=b.jp.slice(0,-suffix.length)
 if(!/^[ぁ-龯ー]+[\p{P}]*$/u.test(stem))return
 let winner
 for(const v of variants){
   if(v.truncated||!(v.ocrScore>.8)||!v.jp?.startsWith(stem)||v.jp.length!==b.jp.length)return
   if(v.jp===b.jp)continue
   if(!/^([!！?？])\1+$/u.test(v.jp.slice(stem.length))||!(v.endScore>b.endScore))return
   if(winner&&winner.jp!==v.jp)return
   winner={jp:v.jp,count:(winner?.count||0)+1}
 }
 if(winner?.count>=2)return winner.jp
}
export async function reread(page,D,vision){
 const W=page.width,H=page.height,tasks=[],apply=[],blocks=D.blocks,skip=new Set()
 const crop=r=>{tasks.push(r);return r}
 for(const [i,b] of blocks.entries()){
   if(b.extra||b.margin||b.truncated||!b.jp)continue
   const c=blocks[i+1]
   if(continuation(b,c)){
     const x=Math.min(b.x,c.x),r={x,y:b.y,w:Math.max(b.x+b.w,c.x+c.w)-x,h:c.y+c.h-b.y}
     const pixels=page.getContext('2d').getImageData(x,b.y+b.h,r.w,c.y-b.y-b.h||1).data
     let dark=0
     for(let j=0;j<pixels.length;j+=4)if(pixels[j]<32)dark++
     if(dark*4<pixels.length*.83)continue
     crop(r)
     apply.push(()=>{
       const norm=s=>s.replace(/[ーッ.!?]+/g,'')
       if(r.truncated||r.ocrScore<.84||norm(r.jp)!==norm(b.jp+c.jp))return
       Object.assign(b,{rawOCR:b.jp+c.jp,joined:b.joined+c.joined},r)
       skip.add(c)
     })
   }else if(b.jp.length>=36&&b.w>=W*.115&&b.h>b.w*.9){
     const candidates=[.42,.56].map(f=>{
       const w=Math.round(b.w*f)
       return [crop({x:b.x+w,y:b.y,w:b.w-w,h:b.h}),crop({x:b.x,y:b.y,w,h:b.h})]
     })
     apply.push(()=>{
       for(const [r,l] of candidates){
         const pair=splitEvidence(b,r,l,D)
         if(pair){blocks.splice(blocks.indexOf(b),1,...pair);return}
       }
       const possible=candidates.filter(([r,l])=>!r.truncated&&!l.truncated&&Math.min(r.ocrScore,l.ocrScore)>=.955&&Math.min(r.jp.length,l.jp.length)>=6)
         .map(([r,l])=>({jp:r.jp+l.jp,score:(r.ocrScore*r.jp.length+l.ocrScore*l.jp.length)/(r.jp.length+l.jp.length)}))
         .filter(v=>v.score>b.ocrScore+.004&&distance(v.jp,b.jp)<=b.jp.length*.12).sort((a,b)=>b.score-a.score)
       const best=possible[0]
       if(best&&best.jp!==b.jp)Object.assign(b,{rawOCR:b.jp,jp:best.jp,ocrScore:+best.score.toFixed(3)})
     })
   }else if(b.jp.length>=24&&b.h>3*b.w&&b.w>=W*.06&&b.ocrScore>=.86&&b.ocrScore<.95){
     const full=[-4,2,8].map(d=>crop(expand(b,d,W,H)))
     const tails=[.37,.42].map(f=>crop({x:b.x,y:b.y,w:Math.round(b.w*f),h:b.h}))
     apply.push(()=>{
       const jp=reconcileColumns(b,full,tails)
       if(jp)Object.assign(b,{rawOCR:b.jp,jp})
     })
   }else if(b.jp.length>4&&b.ocrScore>=.75&&b.ocrScore<.92&&/[一-龯]{2}/.test(b.jp)){
     const variants=[4,9,-3].map(d=>crop(expand(b,d,W,H)))
     apply.push(()=>{
       const [a,c,d]=variants
       if(a.jp===c.jp&&a.jp===d.jp&&distance(a.jp,b.jp)===1&&variants.every(v=>!v.truncated&&v.ocrScore>.8)&&Math.max(...variants.map(v=>v.ocrScore))>b.ocrScore)
         Object.assign(b,{rawOCR:b.jp,jp:a.jp,ocrScore:Math.max(...variants.map(v=>v.ocrScore))})
       else if(b.endScore!=null){
         const jp=punctuationConsensus(b,variants)
         if(jp)Object.assign(b,{rawOCR:b.jp,jp})
       }
     })
   }
 }
 if(tasks.length)await vision.ocr(page,tasks)
 for(const fn of apply)fn()
 D.blocks=blocks.filter(b=>!skip.has(b))
}

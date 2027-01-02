import {expand} from './vision.mjs'
import {senses} from './dictionary.mjs'
// MeCab IPADIC Verb.csv, blob a107d6808049b7aa84d8ad943b75a17f9e60e0af.
// Unique hiragana stems of 3+ characters tagged 連用タ接続 in field 9.
import stems from './verb-stems.json' with {type:'json'}
const verbs=new Set(stems)

// A decoder loop can truncate several vertical columns at once. Require
// independent agreement on each half and a unique shared reading at the seam.
export function joinReadings(right,left){
 const a=right.jp,b=left.jp
 if(!a||!b||right.truncated||left.truncated||Math.min(right.ocrScore,left.ocrScore)<.95)return
 for(let n=Math.min(a.length,b.length)-5;n>=5;n--){
   const shared=a.slice(-n)
   if(b.startsWith(shared)&&new Set(shared.match(/[ぁ-龯]/g)).size>=4&&
      a.indexOf(shared)===a.length-n&&b.lastIndexOf(shared)===0)return a+b.slice(n)
 }
}
const plain=s=>s.normalize('NFD').replace(/[゙゚]/g,'')
export async function consensus(page,blocks,vision,geometry){
 const reads=[],actions=[]
 const crop=r=>{reads.push(r);return r}
 for(const b of blocks){
   if(b.margin||!b.jp||b.sourceEdited||b.corrected||b.approved)continue
   // A vertical shout can be mostly punctuation. Read the square glyphs
   // separately and check them against the complete line with wider margins.
   const shout=!b.extra&&!b.truncated&&b.ocrScore>=.75&&b.ocrScore<.9&&
     b.w>=20&&b.jp.match(/^([一-龯]{2,4})([ーｰ]{2,}[!！?？]+)$/u)
   if(shout&&b.h>(shout[1].length+1)*b.w&&b.ocrAlternatives?.length&&!senses(shout[1])){
     const [word,suffix]=shout.slice(1)
     const view=(r,f)=>crop(expand(r,Math.round(f*b.w),page.width,page.height))
     const full=view(b,.14)
     const words=[.9,.95].map((scale,i)=>view({...b,h:Math.round(b.w*word.length*scale)},i ? .1 : .07))
     actions.push(()=>{
       const jp=words[0].jp
       if(!jp||jp.length!==word.length||!/^[一-龯]+$/.test(jp)||full.jp!==jp+suffix||
          full.truncated||!(full.ocrScore>=.8)||words[0].h===words[1].h||
          !words.every(v=>v.jp===jp&&!v.truncated&&v.ocrScore>b.ocrScore&&v.ocrScore>=.88))return
       const pos=[...word].findIndex((c,i)=>c!==jp[i])
       if(pos<0||word.slice(pos+1)!==jp.slice(pos+1)||!senses(jp)||
          !b.ocrAlternatives.some(([p,c])=>p===word.slice(0,pos)&&c===word[pos]))return
       Object.assign(b,{rawOCR:b.jp,jp:full.jp,ocrScore:Math.min(...words.map(v=>v.ocrScore))})
       delete b.ocrAlternatives
     })
   }
   if(geometry?.consensus===4)continue
   // Tight, compact captions can lose the outside strokes of a kanji.
   // Require two distinct margins to confirm the same decoder alternative.
   if(!b.extra&&!b.truncated&&b.ocrScore>=.75&&b.ocrScore<.94&&
      b.jp.length>=3&&b.jp.length<=12&&b.h>=b.w*.65&&b.h<=b.w*2&&
      b.ocrAlternatives?.length){
     const choices=b.ocrAlternatives.filter(([p,g,a])=>/^[一-龯]$/.test(g)&&/^[一-龯]$/.test(a)&&b.jp.startsWith(p+g))
     if(choices.length){
       const views=[.15,.21].map(f=>expand(b,Math.round(f*Math.min(b.w,b.h)),page.width,page.height))
       if(views[0].w!==views[1].w&&views[0].h!==views[1].h){
         reads.push(...views)
         actions.push(()=>{
           const jp=views[0].jp
           if(!views.every(v=>!v.truncated&&v.jp===jp&&v.ocrScore>=.95&&v.ocrScore>b.ocrScore))return
           if(!choices.some(([p,g,a])=>jp===p+a+b.jp.slice(p.length+g.length)))return
           Object.assign(b,{rawOCR:b.jp,jp,ocrScore:Math.min(...views.map(v=>v.ocrScore))})
           delete b.ocrAlternatives
         })
       }
     }
   }
   // Tall text boxes squeeze two columns into the same square. Check a
   // suspect verb against the first column alone, preserving all other text.
   if(!b.extra&&!b.truncated&&b.h>=2.5*b.w&&b.h<5*b.w&&b.w>=32&&
      b.jp.length>=12&&b.ocrScore>=.85&&b.ocrScore<.98){
     const verb=b.jp.match(/^([一-龯]+[をがにでとへは])([ぁ-ん]{3,8}?)([てただで])(?=[ァ-ヶ一-龯])/u)
     if(verb&&!verbs.has(verb[2])&&verb[0].length<=b.jp.length*.65){
       const col={x:b.x+Math.round(.46*b.w),y:b.y,w:Math.round(.58*b.w),h:Math.round(.92*b.h)}
       const dy=Math.round(.05*b.h)
       const views=[crop(col),crop({...col,y:col.y+dy,h:col.h-dy})]
       actions.push(()=>{
         const jp=views[0].jp
         if(!jp||jp.length!==verb[0].length||!jp.startsWith(verb[1])||!jp.endsWith(verb[3])||
            !views.every(v=>!v.truncated&&v.ocrScore>=.88&&v.jp===jp)||
            !verbs.has(jp.slice(verb[1].length,-1))||[...jp].filter((c,i)=>b.jp[i]!==c).length!==1)return
         Object.assign(b,{rawOCR:b.jp,jp:jp+b.jp.slice(jp.length),ocrScore:Math.min(...views.map(v=>v.ocrScore))})
         delete b.ocrAlternatives
       })
     }
   }
   if(geometry?.consensus===3)continue
   // A small number badge and a larger title can share one detector box.
   // Preserve the badge and isolate the clause only if both boundaries
   // and both line heights give the same reading.
   const label=!b.extra&&!b.truncated&&b.h>=16&&b.w>=5*b.h&&b.ocrScore<.85&&
     b.jp.match(/^([^\p{L}\p{N}\s]\d{1,3}[^\p{L}\p{N}\s])([ぁ-んァ-ヺー一-龯]{5,})$/u)
   if(label){
     const rows=[.9,1.05].flatMap(scale=>{
       const dx=Math.round(b.w*label[1].length/b.jp.length*scale)
       return [.15,.075].map(f=>crop(expand({...b,x:b.x+dx,w:b.w-dx},-Math.round(b.h*f),page.width,page.height)))
     })
     actions.push(()=>{
       const jp=rows[0].jp
       if(!jp||jp.length!==label[2].length||!jp.startsWith(label[2].slice(0,2))||
          !/^[ぁ-んァ-ヺー一-龯]+$/u.test(jp)||!rows.every(r=>!r.truncated&&r.jp===jp&&r.ocrScore>=.91))return
       const {x,w}=rows[1]
       Object.assign(b,{rawOCR:b.jp,x,w,jp,ocrScore:Math.min(...rows.map(r=>r.ocrScore)),banner:true})
     })
     continue
   }
   // A stray OCR separator can join a large heading to small print.
   // Require the same complete prefix in three independent lower bounds.
   const heading=!b.extra&&b.w>=2*b.h&&b.ocrScore<.9&&b.jp.match(/^([ぁ-んァ-ヺー一-龯]{10,})[>＞][^>＞]+$/u)
   if(heading){
     const rows=[.73,.78,.82].map(f=>crop({x:b.x,y:b.y,w:b.w,h:Math.round(b.h*f)}))
     actions.push(()=>{
       if(new Set(rows.map(r=>r.h)).size!==3||!rows.every(r=>!r.truncated&&r.jp===heading[1]&&r.ocrScore>=.92))return
       Object.assign(b,{rawOCR:b.jp,jp:heading[1],h:rows[1].h,ocrScore:Math.min(...rows.map(r=>r.ocrScore)),banner:true})
     })
     continue
   }
   if(b.extra){
     // A decorative marker may resemble an opening quote. Require agreement
     // on the whole clause and an independent reading of a printed marker.
     const text=s=>s?.match(/^[『◆◇●〇■★※]([ぁ-んァ-ヺー一-龯]{7,}?)[ー―….。・]+$/u)?.[1]
     const clause=text(b.jp)
     if(!b.truncated&&b.h>=3*b.w&&b.ocrScore>=.7&&b.ocrScore<.9&&clause&&
        (clause.match(/[一-龯]/g)||[]).length>=3&&/[ぁ-ん].*[ぁ-ん]/.test(clause)){
       const rows=[-4,2,4].map(n=>crop(expand(b,n,page.width,page.height)))
       actions.push(()=>{
         const marker=rows.find(r=>/^[◆◇●〇■★※]/.test(r.jp))
         if(!marker||!rows.every(r=>!r.truncated&&text(r.jp)===clause&&r.ocrScore>=.85))return
         const score=Math.max(...rows.map(r=>r.ocrScore))
         if(score>=.90&&score>b.ocrScore)Object.assign(b,{rawOCR:b.jp,jp:marker.jp,ocrScore:marker.ocrScore,captionAgreement:score})
       })
     }
     continue
   }
   if(geometry?.consensus===2)continue
   // A narrow two column caption may lose a stroke when the whole box
   // is resized for OCR. Reuse the same three views on the last column
   // if the decoder also saw an earlier kanji in the predicate.
   const alternatives=b.ocrAlternatives?.filter(([p,g,a])=>
     p.length>b.jp.length/2&&/^[一-龯]$/.test(a)&&p.includes(a)&&b.jp.startsWith(p+g))
   if(alternatives?.length===1&&!b.truncated&&b.ocrScore>=.9&&b.h>=4*b.w&&b.jp.length>=16){
     const [prefix,glyph,alt]=alternatives[0]
     const expected=prefix+alt+b.jp.slice(prefix.length+glyph.length)
     const left={x:b.x,y:b.y,w:Math.round(b.w/2),h:b.h}
     const views=[-1,0,2].map(n=>crop(expand(left,n,page.width,page.height)))
     actions.push(()=>{
       const suffix=views[0].jp
       if(!suffix||!expected.endsWith(suffix)||expected.length-suffix.length>prefix.length-4)return
       // Wider crops can include neighbouring ink. Every view must
       // improve on the full block and two must be high confidence.
       if(!views.every(v=>v.jp===suffix&&!v.truncated&&v.ocrScore>b.ocrScore)||
          views.filter(v=>v.ocrScore>=.97).length<2)return
       b.rawOCR=b.jp
       b.jp=expected
       delete b.ocrAlternatives
     })
     continue
   }
   const pair=geometry&&divided(b,geometry)
   if(pair){
     const groups=pair.map(part=>[0,3,-2].map(n=>crop(expand(part,n,page.width,page.height))))
     actions.push(()=>{
       if(!groups.every(group=>group.every(v=>v.jp?.length>=6&&!v.truncated&&v.ocrScore>=.97&&v.jp===group[0].jp)))return
       const [right,left]=groups.map(group=>group[0].jp)
       if(!b.jp.startsWith(right+left.slice(0,4)))return
       Object.assign(b,{rawOCR:b.jp,jp:right+left,ocrScore:Math.min(...groups.flat().map(v=>v.ocrScore))})
       delete b.truncated
     })
   }else if(b.truncated&&b.ocrScore>=.75&&b.jp.length>=12&&b.w>=b.h&&b.w>=page.width*.16){
     const right=[.49,.5,.51].map(f=>{
       const dx=Math.round(b.w*f)
       return crop({x:b.x+dx,y:b.y,w:b.w-dx,h:b.h})
     })
     const left=[.64,.65,.66].map(f=>crop({x:b.x,y:b.y,w:Math.round(b.w*f),h:b.h}))
     actions.push(()=>{
       const agree=views=>{
         const valid=views.filter(v=>!v.truncated&&v.ocrScore>=.95)
         return valid.find(v=>valid.some(w=>w.w!==v.w&&w.jp===v.jp))
       }
       const r=agree(right),l=agree(left)
       if(!r||!l)return
       const jp=joinReadings(r,l)
       if(!jp||jp.length<=b.jp.length||!jp.startsWith(b.jp.slice(0,2)))return
       Object.assign(b,{rawOCR:b.jp,jp,ocrScore:Math.min(r.ocrScore,l.ocrScore)})
       delete b.truncated
     })
   }else if(!b.truncated&&b.ocrScore>=.92&&b.ocrScore<.96&&b.h>2*b.w&&b.jp.length>=5&&
      /[一-龯]{2}/.test(b.jp)&&plain(b.jp)!==b.jp.normalize('NFD')){
     const views=[-.04,.05,.1].map(f=>crop(expand(b,Math.round(f*b.w),page.width,page.height)))
     actions.push(()=>{
       const jp=views[0].jp
       if(!jp||jp===b.jp||jp.length!==b.jp.length||[...jp].filter((c,i)=>c!==b.jp[i]).length!==1)return
       // A repeated kanji in the same caption can corroborate an OCR
       // runner up. Require every independent crop to support the change.
       const repeated=b.ocrAlternatives?.some(([prefix,glyph,alt])=>
         /^[一-龯]$/.test(alt)&&prefix.includes(alt)&&b.jp.startsWith(prefix+glyph)&&
         jp===prefix+alt+b.jp.slice(prefix.length+glyph.length))
       if(!repeated&&plain(jp)!==plain(b.jp))return
       if(views.every(v=>!v.truncated&&v.jp===jp&&v.ocrScore>b.ocrScore))
         Object.assign(b,{rawOCR:b.jp,jp,ocrScore:Math.min(...views.map(v=>v.ocrScore))})
     })
   }
 }
 if(!reads.length)return false
 await vision.ocr(page,reads)
 for(const apply of actions)apply()
 return true
}

// Residual segmentation reports every unused ink cluster as an effect.
// A complete vertical sentence aligned with adjacent columns is dialogue.
// A narrow white caption can be labelled as an effect. Check its paper
// before spending OCR time, then require a complete Japanese sentence.
export function horizontalCaption(page,b){
 if(!b.extra||b.margin||b.h<12||b.w<page.width*.16)return false
 // Retain compact headings that qualify for independent OCR confirmation.
 if(b.w<6*b.h&&!(b.w>2.7*b.h&&b.h>page.height*.018))return false
 const w=Math.round(b.w),h=Math.round(b.h)
 const pixels=page.getContext('2d').getImageData(Math.round(b.x),Math.round(b.y),w,h).data
 let light=0,dark=0
 for(let i=0;i<pixels.length;i+=4){
   if(pixels[i]>224&&pixels[i+1]>224&&pixels[i+2]>224)light++
   if(pixels[i]<100&&pixels[i+1]<100&&pixels[i+2]<100)dark++
 }
 return light>w*h*.5&&dark>w*h*.045
}
export function classifyColumns(blocks){
 for(const b of blocks){
   if(b.extra&&b.horizontalCaption&&!b.truncated&&b.ocrScore>=.92&&
      /^[ぁ-龯ー]{7,}[。！？!?]+$/u.test(b.jp)&&/[はにがをでとのへも]/.test(b.jp)&&
      /[ぁ-ん]{2}/.test(b.jp)&&(b.jp.match(/[一-龯]/g)||[]).length>=2){
     b.extra=false;b.caption=true
     continue
   }
   // A tall caption with a Japanese clause can sit directly on the art.
   // Keep isolated sound words and short margin fragments out of dialogue.
   if(b.extra&&!b.truncated&&(b.ocrScore>=.9||b.captionAgreement>=.9)&&b.h>=3*b.w&&
      (b.jp?.match(/[一-龯]/g)||[]).length>=3&&/[ぁ-ん].*[ぁ-ん]/.test(b.jp)&&
      /^[◆◇●〇■★※]?[ぁ-龯ー]{7,}[―ー…。.！!？?]*$/.test(b.jp)&&/[はにがをでとのへも]/.test(b.jp)){
     b.extra=false;b.residualColumn=true;b.caption=true
     if(/^[◆◇●〇■★※]/.test(b.jp))b.banner=true
     continue
   }
   if(b.extra&&!b.truncated&&b.ocrScore>=.92&&b.h>=1.5*b.w&&b.jp?.length>=10&&
      /[一-龯]{2}/.test(b.jp)&&/[ぁ-ん]{3}/.test(b.jp)&&blocks.some(a=>
        a.staggered&&a.x>b.x+b.w&&a.x-b.x-b.w<b.w&&a.y<b.y&&a.y+a.h>b.y)){
     b.extra=false;b.residualColumn=true
     continue
   }
   if(!b.extra||b.truncated||!(b.ocrScore>=.97)||b.h<3*b.w||
      !/^[一-龯ぁ-んァ-ヺー]{4,}[。!?！？…]*$/.test(b.jp)||!/[一-龯]{2}/.test(b.jp)||!/[ぁ-ん]{2}/.test(b.jp))continue
   const near=blocks.filter(a=>!a.extra&&!a.residualColumn&&!a.margin&&!a.truncated&&a.ocrScore>=.9&&
     a.x>=b.x+b.w&&a.x-b.x-b.w<=b.w*.6&&a.w>=2*b.w&&a.h>=b.h*.9&&
     b.y>=a.y-b.w*.5&&Math.abs(a.y+a.h-b.y-b.h)<=b.w*.5&&/[一-龯]/.test(a.jp))
   if(near.length===1){b.extra=false;b.residualColumn=true}
 }
}

// Column splits inherit a single detector height. Measure each column's
// text separately so a staggered pair does not include two empty half pages.
function column(b,{s,ox,oy,seg}){
 const spans=[]
 for(let y=b.y;y<b.y+b.h;y+=2){
   const start=Math.floor(y*s+oy)*1024
   let ink=0
   for(let x=b.x;x<b.x+b.w;x+=2)if(seg[start+Math.floor(x*s+ox)]>.39)ink++
   if(ink<b.w*.045)continue
   const prev=spans.at(-1)
   if(!prev||y-prev.end>b.w*.35)spans.push({y,end:y})
   else prev.end=y
 }
 const substantial=spans.filter(r=>r.end-r.y>=b.h*.1)
 if(substantial.length!==1)return
 const span=substantial[0]
 if(span.end-span.y<b.h*.3)return
 const y=Math.max(b.y,span.y-5)
 return {...b,y,h:Math.min(b.y+b.h,span.end+6)-y,staggered:true}
}
export function staggeredColumns(d){
 const changes=[]
 for(const r of d.blocks){
   if(r.extra||r.h<3*r.w||r.w*d.s<24||r.margin)continue
   const l=d.blocks.find(b=>!b.extra&&!b.margin&&b!==r&&b.x+b.w===r.x&&b.h===r.h&&b.y===r.y&&b.h>3*b.w&&b.w*d.s>=24)
   if(!l)continue
   const a=column(r,d),b=column(l,d)
   if(!a||!b||b.y-a.y<r.h*.25||b.y+b.h-a.y-a.h<r.h*.25||a.y+a.h<b.y-r.h*.1)continue
   if(a.y-r.y>r.h*.08||l.y+l.h-b.y-b.h>l.h*.08)continue
   changes.push([r,a],[l,b])
 }
 return changes
}

// An empty vertical seam separates two vertically offset blocks of text.
function divided(b,{s,ox,oy,seg}){
 if(b.extra||b.margin||!(b.ocrScore<.98)||b.jp.length<20||b.h<b.w*1.25||b.w*s<90)return
 const x0=b.x,y0=b.y,w=b.w,h=b.h
 let best=Infinity,cut
 for(let x=Math.round(x0+w*.32);x<=x0+w*.68;x++){
   let count=0
   for(let y=y0;y<y0+h;y+=2)if(seg[Math.floor(y*s+oy)*1024+Math.floor(x*s+ox)]>.39)count++
   if(count<best||count===best&&Math.abs(x-x0-w/2)<Math.abs(cut-x0-w/2)){best=count;cut=x}
 }
 if(best>0)return
 let top=y0+h,bottom=y0
 for(let y=y0;y<y0+h;y++){
   const k=Math.floor(y*s+oy)*1024
   for(let x=x0;x<x0+w;x+=2)if(seg[k+Math.floor(x*s+ox)]>.39){
     if(x<cut)top=Math.min(top,y)
     else bottom=Math.max(bottom,y)
   }
 }
 if(top<y0+.35*h||bottom>y0+.8*h||bottom<top||bottom-top>.25*h||top>y0+.7*h)return
 return [{x:cut,y:y0,w:x0+w-cut,h:bottom-y0+5},{x:x0,y:top-4,w:cut-x0,h:y0+h-top+4}]
}

import mimetic from './mimetic.json' with {type:'json'}
const marks=new Set(mimetic)
// Short motion marks printed on shaded art can resemble narrow balloons.
// Require independent lexical and visual evidence. Protect names and edits.
export function classifyMarks(page,blocks,names,glossary){
 for(const b of blocks){
   if(b.extra||b.manual||b.approved||b.sourceEdited||b.caption||b.banner||
      !(b.confidence<.7&&b.ocrScore<.95&&b.h>b.w&&b.w>0))continue
   const word=/^([ァ-ヺー]{2,8})(?:[・.…]+)?$/u.exec(b.jp)?.[1]
   if(!marks.has(word)||Object.hasOwn(names,word)||Object.hasOwn(glossary,word))continue
   const pad=Math.ceil(b.w/4)
   const left=Math.round(b.x)-pad,top=Math.round(b.y)-pad
   const w=Math.round(b.w)+pad*2,h=Math.round(b.h)+pad*2
   if(left<0||top<0||left+w>page.width||top+h>page.height)continue
   const data=page.getContext('2d').getImageData(left,top,w,h).data
   let shaded=0,total=0
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     if(x>=pad&&x<w-pad&&y>=pad&&y<h-pad)continue
     const i=4*(y*w+x)
     if(Math.min(data[i],data[i+1],data[i+2])<235)shaded++
     total++
   }
   if(shaded>total/2)b.extra=true
 }
}

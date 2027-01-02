import {properReading,surnameReading} from './surnames.mjs'
import {senses} from './dictionary.mjs'
import {similarGlyphs} from './lexicon.mjs'
import {roman} from './roman.mjs'
export {roman}
import {verticalBounds} from './reread.mjs'
import {expand} from './vision.mjs'

// Find vertical ink runs independently of the OCR's word boundaries.
function inkBands(bits,gap){
 const groups=[]
 for(let i=0;i<bits.length;i++)if(bits[i]){
   if(!groups.length||i-groups.at(-1)[1]>gap)groups.push([i,i+1])
   else groups.at(-1)[1]=i+1
 }
 return groups
}
function printedBoundary(page,b,tasks,apply){
 if(b.ocrScore<.94||b.literal||b.corrected||b.approved||b.sourceEdited||b.h<1.6*b.w||b.w<28||b.h*b.w>350000)return
 const intro=b.jp.match(/^([ぁ-んァ-ヶ一-龯]{1,4}は)([一-龯]{3,6})(?=[ぁ-ん!?。、！？…]|$)/u)
 const run=b.jp.match(/^[ァ-ヶー]{3,}(?=[ぁ-ん])/u)?.[0]
 const alt=run&&similarGlyphs[run.at(-1)]
 const call=b.jp.match(/^([一-龯]{2,4})(?:くん|君|ちゃん|さん|様|殿|先輩)[!！?？.…]*$/u)
 if(!intro&&!alt&&!call)return
 const {x,y,w,h}=b,data=page.getContext('2d').getImageData(x,y,w,h).data
 const cols=new Uint8Array(w)
 for(let i=0;i<w*h;i++)if(data[i*4]<140)cols[i%w]=1
 // Even a single clear column can separate ruby from the base text.
 const bands=inkBands(cols,intro||call?0:2).reverse()
 const [l,r]=bands[0]||[]
 if(!(r-l>=9))return
 const rows=new Uint8Array(h)
 for(let j=0;j<h;j++)for(let i=l;i<r;i++)if(data[(j*w+i)*4]<140)rows[j]=1
 const top=rows.indexOf(1),bottom=rows.lastIndexOf(1)+1
 if(call){
   // Ruby on a direct address covers the surname, not the honorific.
   // Validate its position and read both margins in the existing OCR batch.
   const [a,d]=bands[1]||[],cell=d-a
   if(!(cell>0&&r-l<=cell*.48&&l-d<cell*.35&&top<cell*.45&&
       Math.abs(bottom-cell*call[1].length)<cell*.5))return
   const glyphs=inkBands(rows,Math.round((r-l)*.25))
   if(glyphs.length<3||glyphs.length>8||glyphs.some(([s,e])=>e-s<(r-l)*.45||e-s>(r-l)*1.6))return
   const box={x:x+l,y:y+top,w:r-l,h:bottom-top}
   const crops=[.12,.22].map(f=>expand(box,Math.ceil(f*box.w),page.width,page.height))
   if(crops[0].w===crops[1].w)return
   tasks.push(...crops)
   apply.push(()=>{
     const kana=crops[0].jp
     if(!/^[ぁ-ん]{3,8}$/u.test(kana)||kana.length!==glyphs.length||
        !crops.every(c=>!c.truncated&&c.ocrScore>=.85&&c.jp===kana)||
        !crops.some(c=>c.ocrScore>=.9))return
     const name=surnameReading(kana.replace(/./gu,k=>String.fromCharCode(k.charCodeAt(0)+96)))
     const known=properReading(call[1])
     if(!name||known&&name!==known)return
     b.ruby=kana
     b.nameReadings={[call[1]]:name}
   })
   return
 }
 if(intro){
   const [a,d]=bands[1]||[],cell=h/(intro[1].length+intro[2].length)
   if(!(d-a>=cell*.7&&d-a<=cell*1.25&&(r-l)<=(d-a)*.62&&l-d<cell*.35))return
   if(Math.abs(top-cell*intro[1].length)>.45*cell||h-bottom>.5*cell)return
   const ruby={x:x+l,y:y+top,w:r-l,h:bottom-top}
   tasks.push(ruby)
   apply.push(()=>{
     if(ruby.truncated||!(ruby.ocrScore>=.95)||!/^\p{Script=Hiragana}{4,12}$/u.test(ruby.jp))return
     const key=intro[2],matches=[]
     for(let i=2;i<key.length&&i<=4;i++){
       const family=key.slice(0,i),last=properReading(family)
       if(!last)continue
       for(let j=2;j<=ruby.jp.length-2;j++){
         const first=roman(ruby.jp.slice(j))
         if(roman(ruby.jp.slice(0,j))===last&&first)matches.push({family,last,first})
       }
     }
     if(matches.length!==1)return
     const {family,last,first}=matches[0]
     b.ruby=ruby.jp
     b.nameReadings={[family]:last,[key]:first+' '+last}
   })
 }else{
   // Only accept a change if the isolated column reads the same
   // following characters and a clear word space precedes the glyph.
   const cell=r-l,parts=inkBands(rows,Math.round(cell*.25))
   if(parts.length!==2)return
   const gap=parts[1][0]-parts[0][1],start=parts[1][0]
   if(gap<cell*.45||gap>cell*1.4||Math.abs((parts[0][1]-top)/cell-(run.length-1))>.35)return
   const word={x:x+l,y:y+start,w:cell,h:bottom-start}
   if(word.h<cell*1.7)return
   tasks.push(word)
   apply.push(()=>{
     if(word.truncated||!(word.ocrScore>=.95)||!word.jp?.startsWith(alt)||word.jp.length<2||
        !b.jp.slice(run.length).startsWith(word.jp.slice(1)))return
     b.rawOCR??=b.jp
     b.jp=run.slice(0,-1)+'、'+alt+b.jp.slice(run.length)
   })
 }
}
// Separate offset text columns when a single OCR crop collapses into repetition.
// A full height column cut through two staggered balloons can leave
// half of the lower sentence inside the upper one. Prefer the blank row.
export function splitBalloons(b,D,splitColumns,page){
 const columns=splitColumns(b,D)
 if(columns.length!==2)return columns
 if(b.h>=2*b.w){
   const pair=stepped(b,D,true)
   if(pair&&pair[1].y-pair[0].y-pair[0].h>=b.w*.12)return pair
 }
 const [right,left]=columns
 if(page&&left.y>right.y&&left.x+left.w<right.x)trimBorder(page,right)
 return columns
}
// A narrow column can include artwork below a balloon. Follow the
// sloping outline across the crop and out to the balloon corner.
function trimBorder(page,b){
 const {x,y,w,h}=b,width=w+Math.ceil(.12*w)
 if(w<12||h<5*w||x+width>page.width||width*h>350000)return
 const data=page.getContext('2d').getImageData(x,y,width,h).data
 const dark=(i,j)=>data[4*(j*width+i)]<140
 let last=-1
 for(let j=0;j<h-w;j++){
   let i=0
   while(i<w&&!dark(i,j))i++
   if(i===w)continue
   if(last>=3*w&&j-last>.4*w&&j-last<w&&i===0){
     let row=j
     for(;i<width;i++){
       if(!dark(i,row)){
         if(!dark(i,row+1))break
         row++
       }
     }
     if(i===width&&row-j>.18*w&&row-j<.8*w){
       b.h=Math.round((last+1+j)/2)
       return
     }
   }
   last=j
 }
}
export function stepped(b,D,geometryOnly=false){
 if(b.extra||!geometryOnly&&!b.truncated&&b.ocrScore>.7||Math.min(b.w,b.h)*D.s<70)return
 const rows=[]
 for(let y=b.y;y<b.y+b.h;y++){
   let l=Infinity,r=-1
   const start=Math.floor(y*D.s+D.oy)*1024
   for(let x=b.x;x<b.x+b.w;x++)if(D.seg[start+Math.floor(x*D.s+D.ox)]>.35){l=Math.min(l,x);r=x}
   if(r>=0)rows.push({y,l,r})
 }
 const bounds=a=>{
   const x=Math.min(...a.map(t=>t.l))
   return {x,y:a[0].y,w:Math.max(...a.map(t=>t.r))-x+1,h:a.at(-1).y-a[0].y+1,confidence:b.confidence,extra:false}
 }
 let best=0,pair
 for(let i=1;i<rows.length;i++){
   const gap=rows[i].y-rows[i-1].y
   if(gap*D.s<6||gap<=best)continue
   const a=bounds(rows.slice(0,i)),c=bounds(rows.slice(i))
   if(Math.min(a.h,c.h)<b.h*.24)continue
   // A narrow upper balloon can sit over a wider paragraph. A vertical
   // cut would attach the first lower column to the upper balloon.
   const stacked=geometryOnly&&a.h>=3*a.w&&a.w*D.s>=12&&c.w>=2*a.w&&
     c.h>c.w&&a.x>c.x+c.w/2&&gap>=a.w*.6
   if(!stacked&&(Math.min(a.w,c.w)<b.w*.24||Math.max(a.w,c.w)>b.w*.74))continue
   if(Math.abs(a.x+a.w/2-c.x-c.w/2)<.33*b.w)continue
   pair=[a,c];best=gap
 }
 return pair
}
// A horizontal name card can show two groups of small kana above
// larger kanji. Require a second use as a form of address on this page.
function nameCard(page,b,blocks,tasks,apply){
 if(b.extra||b.truncated||b.ocrScore<.94||b.w<=b.h||b.h<42||b.y<3||
    !/^\p{Script=Han}{4,10}$/u.test(b.jp))return
 const family=b.jp.slice(0,2)
 if(!blocks.some(a=>a!==b&&!a.extra&&a.ocrScore>.94&&new RegExp(family+'(?:くー?ん|さん|君|ちゃん|様)').test(a.jp)))return
 const {w,h,x,y}=b,p=page.getContext('2d').getImageData(x,y,w,h).data
 const columns=new Uint8Array(w)
 for(let j=0;j<h*.5;j++)for(let i=0;i<w;i++)if(p[(j*w+i)*4]<135)columns[i]=1
 let start=0,end=0
 for(let i=0;i<w;i++){
   if(columns[i])continue
   let k=i
   while(i<w&&!columns[i])i++
   if(k>.3*w&&i<.85*w&&i-k>end-start){start=k;end=i}
 }
 if(end-start<.07*w)return
 const givenCount=Math.round((w-end)*2/start)
 if(givenCount<1||givenCount>3||givenCount+2>=b.jp.length)return
 const full=b.jp.slice(0,2+givenCount)
 const views=[.2,.23].map(scale=>[[0,start+3],[end-3,w]].map(([l,r])=>{
   const v={x:x+l,y:y-2,w:r-l,h:Math.round(h*scale)}
   tasks.push(v);return v
 }))
 apply.push(()=>{
   const [f,g]=views[0]
   if(views.some(row=>row.some((v,i)=>v.truncated||v.ocrScore<.95||v.jp!==views[0][i].jp||!/^[ぁ-ん]{2,8}$/.test(v.jp))))return
   const last=roman(f.jp),first=roman(g.jp)
   if(!first||!last)return
   b.nameReadings={[family]:last,[full]:first+' '+last}
   b.ruby=f.jp+' '+g.jp
 })
}
// Preserve each OCR reading, but translate a short continuation in the
// same caption together. A rule or illustration across the seam vetoes it.
export function joinContinuation(page,blocks){
 const eligible=c=>!c.extra&&!c.truncated&&c.ocrScore>=.85&&!c.literal&&c.jp
 for(const a of [...blocks]){
   if(!blocks.includes(a)||!eligible(a)||!/[ぁ-んァ-ヶ一-龯]$/.test(a.jp))continue
   const b=blocks.find(b=>eligible(b)&&b.x+b.w===a.x&&a.y===b.y&&a.h===b.h)
   if(!b||b.w>a.w*.6||b.h<4*b.w||!/^([ァ-ヶー]{3,}|[ぁ-ん]{3,})/.test(b.jp))continue
   const ctx=page.getContext('2d')
   const seam=ctx.getImageData(a.x-1,a.y,3,a.h).data
   if(seam.some((v,i)=>i%4===0&&v<190))continue
   a.x=b.x;a.w+=b.w;a.jp+=b.jp
   a.ocrScore=Math.min(a.ocrScore,b.ocrScore)
   blocks.splice(blocks.indexOf(b),1)
 }
}
// Read the entire column before narrowing its paint area. Reverse text
// often needs the larger crop to keep the OCR model from confusing strokes.
function offsetColumns(a,b,D){
 const r=verticalBounds(a,D),l=verticalBounds(b,D)
 if(l.y-r.y<a.h*.18||l.y+l.h-r.y-r.h<a.h*.18||
    Math.min(r.h,l.h)<a.h*.22||r.y+r.h-l.y>a.h*.3)return false
 Object.assign(a,r);Object.assign(b,l)
 return true
}

function repairColumns(page,D){
 const tasks=[],apply=[],blocks=D.blocks
 const check=(r,pad)=>{
   const pair=[r,expand(r,pad,page.width,page.height)]
   tasks.push(...pair)
   return pair
 }
 const agree=pair=>pair.every(c=>!c.truncated&&c.ocrScore>=.95&&c.jp===pair[0].jp)
 for(const a of blocks){
   if(a.extra||a.truncated||!a.jp)continue
   printedBoundary(page,a,tasks,apply)
   // A drawn out breath can be indexed as one kana and several dots.
   // Require the intervening stroke and two consistent complete readings.
   if(a.jp.length<=2&&a.ocrScore<.94&&a.w>=page.width*.06&&a.h<2*a.w){
     const tails=blocks.filter(t=>!t.extra&&/^[.…。]+$/.test(t.jp)&&t.y>=a.y+a.h&&
       t.y<a.y+a.h+1.5*a.w&&Math.abs(t.x+t.w/2-a.x-a.w/2)<.25*a.w).sort((a,b)=>a.y-b.y)
     let end=a.y+a.h
     const parts=[]
     for(const t of tails){
       if(t.y-end>a.w*.25)break
       parts.push(t);end=Math.max(end,t.y+t.h)
     }
     if(parts.length&&end-a.y>1.6*a.h){
       const r={x:a.x,y:a.y,w:a.w,h:end-a.y}
       const pad=Math.max(2,Math.round(a.w*.02))
       const pair=[pad,pad+1].map(d=>expand(r,d,page.width,page.height))
       tasks.push(...pair)
       apply.push(()=>{
         const jp=pair[0].jp
         if(!pair.every(c=>!c.truncated&&c.ocrScore>=.9&&c.jp===jp)||
            !/^[はハふフ]ー+[.…。]+$/.test(jp)||!a.jp.startsWith(jp[0]))return
         const ctx=page.getContext('2d')
         const px=ctx.getImageData(a.x,a.y+a.h,a.w,r.h-a.h).data
         let stroke=0
         for(let j=0;j<r.h-a.h;j++){
           let ink=0
           for(let i=Math.floor(a.w*.15);i<a.w*.85;i++)if(px[4*(j*a.w+i)]<150){
             if(Math.abs(i-a.w/2)>a.w*.32)return
             ink++
           }
           if(ink>a.w*.15)return
           if(ink)stroke++
         }
         if(stroke<(r.h-a.h)*.6)return
         const inset=Math.floor(a.w*.15)
         const tail={x:a.x+inset,y:a.y+a.h,w:a.w-2*inset,h:r.h-a.h}
         Object.assign(a,{tail,jp,rawOCR:a.jp,literal:'SIGH...',sound:true,ocrScore:Math.min(...pair.map(c=>c.ocrScore))})
         for(const t of parts)if(blocks.includes(t))blocks.splice(blocks.indexOf(t),1)
       })
     }
   }
   const b=blocks.find(b=>!b.extra&&!b.truncated&&b.x+b.w===a.x&&b.y===a.y&&b.h===a.h)
   if(!b)continue
   if(offsetColumns(a,b,D)){
     for(const c of [a,b]){
       if(c.ocrScore>=.95||Math.min(c.w,c.h)<25)continue
       const views=[0,2,-2].map(d=>expand(c,d,page.width,page.height))
       tasks.push(...views)
       apply.push(()=>{
         const valid=views.filter(t=>!t.truncated&&t.ocrScore>=.95&&t.ocrScore>c.ocrScore&&
           /[ぁ-龯]/.test(t.jp)&&t.jp.length>=c.jp.length*.6&&
           views.some(v=>v!==t&&!v.truncated&&v.ocrScore>=.95&&v.jp===t.jp))
         const best=valid.sort((x,y)=>y.ocrScore-x.ocrScore)[0]
         if(best&&best.jp!==c.jp)Object.assign(c,{rawOCR:c.jp,jp:best.jp,ocrScore:best.ocrScore})
       })
     }
     continue
   }
   const w=a.w+b.w
   // A prolonged vowel spanning columns can look like a Latin I.
   if(/[ー]$/.test(a.jp)&&/^[Iー]+[っッ][!?]+$/.test(b.jp)){
     const pair=check({x:b.x,y:a.y,w,h:a.h},3)
     apply.push(()=>{
       if(!agree(pair)||pair[0].jp!==a.jp+b.jp.replaceAll('I','ー'))return
       Object.assign(a,pair[0]);blocks.splice(blocks.indexOf(b),1)
     })
     continue
   }
   // A neighboring effect can occupy one side of the upper balloon.
   // Locate a horizontal gap and use the lower text to estimate column width.
   if(Math.min(a.ocrScore,b.ocrScore)>.8||a.h<2*w)continue
   const rows=[]
   for(let y=a.y;y<a.y+a.h;y++){
     const off=Math.floor(y*D.s+D.oy)*1024
     let l=Infinity,r=-1
     for(let x=b.x;x<a.x+a.w;x++)if(D.seg[off+Math.floor(x*D.s+D.ox)]>.35){l=Math.min(l,x);r=x}
     if(r>=0)rows.push({y,l,r})
   }
   let gap=0,k
   for(let i=1;i<rows.length;i++){
     const d=rows[i].y-rows[i-1].y
     if(d>gap&&rows[i-1].y>a.y+.25*a.h&&rows[i].y<a.y+.75*a.h){gap=d;k=i}
   }
   if(gap*D.s<8)continue
   const lower=rows.slice(k),x=Math.min(...lower.map(t=>t.l)),end=Math.max(...lower.map(t=>t.r))+1
   const span=end-x,pad=Math.ceil(2/D.s)
   if(span>w*.65||span<w*.3||end>a.x+pad)continue
   const top=check({x:a.x+a.w-span-2*pad,y:a.y,w:span+2*pad,h:rows[k-1].y-a.y+1},pad)
   const bottom=check({x:x-pad,y:rows[k].y-pad,w:span+2*pad,h:a.y+a.h-rows[k].y+pad},pad)
   apply.push(()=>{
     if(!agree(top)||!agree(bottom))return
     const u=top[0],v=bottom[0]
     if(u.jp.length<5||v.jp.length<4||!u.jp.startsWith(a.jp.slice(0,3))||
        !b.jp.endsWith(v.jp)||!u.jp.endsWith(b.jp.slice(0,-v.jp.length)))return
     Object.assign(a,u);Object.assign(b,v)
   })
 }
 return {tasks,apply}
}

// The detector's residual map includes display captions as well as sounds.
// Require a coherent phrase and enough space for full sized printed glyphs.
export function displayCaption(b,page){
 if(!b.extra||b.truncated||b.verticalParts||!(b.ocrScore>=.92)||b.w>2*b.h||
    b.h<page.height*.09||Math.min(b.w,b.h)<page.width*.045)return false
 const text=b.jp.normalize('NFKC')
 if(!/^[ぁ-んァ-ヺー一-龯々]{5,}$/.test(text))return false
 return /[一-龯][ぁ-ん]{1,5}[一-龯]/.test(text)||/[ァ-ヺー]{3,}(?:にて|から|まで|より)$/.test(text)
}
// Compare complete compounds with independent readings on the same page.
// Never let a corrected result vote for another correction.
export function corroborateTerms(blocks){
 const eligible=b=>!b.extra&&!b.truncated&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.literal&&b.jp
 const terms=jp=>jp.match(/[一-龯]{4,}/gu)||[]
 const uncertain=blocks.filter(b=>eligible(b)&&b.ocrScore>=.7&&b.ocrScore<.9&&terms(b.jp).length)
 if(!uncertain.length)return
 const support=new Map()
 for(const b of blocks)if(eligible(b)&&b.ocrScore>=.96){
   for(const word of terms(b.jp)){
     if(!support.has(word))support.set(word,new Set())
     support.get(word).add(b.origin??b)
   }
 }
 for(const b of uncertain)for(const word of terms(b.jp)){
   if(support.has(word)||senses(word))continue
   const matches=[]
   for(const [candidate,sources] of support){
     if(candidate.length!==word.length||sources.has(b.origin))continue
     const changes=[]
     for(let i=0;i<word.length;i++)if(word[i]!==candidate[i])changes.push(i)
     if(changes.length>2||!senses(candidate))continue
     const start=b.jp.indexOf(word)
     const confirmed=changes.every(i=>b.ocrAlternatives?.some(([prefix,g,a])=>
       prefix===b.jp.slice(0,start+i)&&g===word[i]&&a===candidate[i]))
     if(changes.length===2&&(!confirmed||sources.size<2))continue
     if(!confirmed&&!(b.ocrScore<.8&&changes[0]>0&&changes[0]<word.length-1))continue
     matches.push(candidate)
   }
   if(matches.length!==1)continue
   b.rawOCR??=b.jp
   b.jp=b.jp.replace(word,matches[0])
   delete b.ocrAlternatives
   break
 }
}
export async function recoverText(page,D,vision){
 // Check unstable digit groups before they become mandatory translation terms.
 const digits=s=>s.normalize('NFKC').match(/\d+/g)?.join('|')
 const numeric=D.blocks.filter(b=>!b.extra&&!b.truncated&&b.ocrScore>=.62&&b.ocrScore<.85&&digits(b.jp))
 if(numeric.length){
   const views=numeric.flatMap(b=>[-1,1].map(sign=>expand(b,sign*Math.max(2,Math.round(.03*Math.min(b.w,b.h))),page.width,page.height)))
   await vision.ocr(page,views)
   numeric.forEach((b,i)=>{
     if(views.slice(i*2,i*2+2).every(t=>!t.truncated&&t.ocrScore>b.ocrScore&&digits(t.jp)!==digits(b.jp)))
       b.disputedNumbers=true
   })
 }
 for(const b of D.blocks)if(displayCaption(b,page)){
   b.extra=false;b.banner=true;b.confidence=b.ocrScore
 }
 const {tasks,apply}=repairColumns(page,D)
 if(tasks.length)await vision.ocr(page,tasks)
 for(const run of apply)run()
 tasks.length=apply.length=0
 joinContinuation(page,D.blocks)
 // A small mark can change one kana. Require two fresh readings and
 // an independent occurrence on the page before changing the source.
 const terms=b=>b.jp?.match(/[ァ-ヶ][ァ-ヶー]{3,}/g)||[]
 const plain=s=>s.normalize('NFD').replace(/[\u3099\u309a]/g,'')
 const names=D.blocks.filter(b=>!b.extra&&!b.truncated&&b.ocrScore>.94).flatMap(terms)
 for(const b of D.blocks){
   nameCard(page,b,D.blocks,tasks,apply)
   // Small ruby above a title can change one character in the OCR.
   // Require the whole line to agree at three independent margins.
   if(!b.extra&&!b.truncated&&/^[一-龯]{2,5}(?:殿|閣下|大臣|陛下|将軍)/.test(b.jp)&&b.w>40){
     const checks=[2,4,9].map(n=>expand(b,n,page.width,page.height))
     tasks.push(...checks)
     apply.push(()=>{
       const next=checks[0].jp
       if(next===b.jp||next.length!==b.jp.length||!next.slice(2)||next.slice(2)!==b.jp.slice(2)||
          !/^[一-龯]{2}/.test(next)||[...next].filter((c,i)=>c!==b.jp[i]).length!==1)return
       if(checks.every(c=>!c.truncated&&c.ocrScore>.95&&c.jp===next)){
         b.rawOCR??=b.jp;b.jp=next;b.ocrScore=Math.min(...checks.map(t=>t.ocrScore))
       }
     })
   }
   if(!b.extra&&!b.truncated&&Math.min(b.w,b.h)>20){
     for(const name of terms(b)){
       const variants=[...new Set(names.filter(t=>name!==t&&plain(name)===plain(t)))]
       if(variants.length!==1)continue
       const expected=b.jp.replace(name,variants[0])
       const crops=[-2,6].map(k=>({x:b.x-k,y:b.y-k,w:b.w+2*k,h:b.h+2*k}))
       if(crops.some(t=>t.x<0||t.y<0||t.x+t.w>page.width||t.y+t.h>page.height))continue
       tasks.push(...crops)
       apply.push(()=>{
         if(crops.every(t=>!t.truncated&&t.jp===expected&&t.ocrScore>.93)&&
            Math.max(...crops.map(t=>t.ocrScore))>b.ocrScore){
           b.rawOCR??=b.jp;b.jp=expected
         }
       })
     }
   }
   if(!b.extra&&b.truncated&&b.ocrScore>.72&&b.confidence>.85&&(
      b.h>3*b.w&&/^[ぁ-龯]{2,}[ー.]{6,}$/.test(b.jp)||
      b.h>2*b.w&&b.ocrScore>.94&&/^[ぁ-龯]+(?:\.{2,}[ぁ-龯]+)*\.{8,}$/.test(b.jp))){
     const check={x:b.x,y:b.y,w:b.w,h:Math.round(b.h*.7)}
     tasks.push(check)
     apply.push(()=>{
       const stem=s=>s.replace(/[ー.]+$/,'')
       if(stem(b.jp)===stem(check.jp)&&check.ocrScore>.7){
         b.rawOCR=b.jp;b.jp=stem(b.jp)+(b.jp.endsWith('.')?'...':'!');b.truncated=false
       }
     })
   }
   const pair=stepped(b,D)
   if(pair){
     tasks.push(...pair)
     apply.push(()=>{
       if(pair.every(a=>!a.truncated&&a.ocrScore>=.88&&/[\p{Script=Han}ぁ-んァ-ヶ]{3}/u.test(a.jp)))
         D.blocks.splice(D.blocks.indexOf(b),1,...pair)
     })
   }
   if(b.extra&&b.ocrScore>.96&&b.w>b.h*2.7&&b.h>page.height*.018&&(/[\p{Script=Han}ぁ-んァ-ヶ]{4}/u.test(b.jp)||/^[ァ-ヶー]{3,}\d+$/.test(b.jp))){
     const check={x:b.x,y:b.y+2,w:b.w,h:b.h-4}
     tasks.push(check)
     apply.push(()=>{
       if(check.jp===b.jp&&check.ocrScore>.94&&!check.truncated){
         b.extra=false;b.banner=true;b.confidence=check.ocrScore
       }
     })
   }
   // A vertical, quoted four kanji name may have a separate kana reading.
   if(b.extra||b.h<b.w*2.5||!/^「\p{Script=Han}{4}」$|^『\p{Script=Han}{4}』$/u.test(b.jp))continue
   const readings=[.27,.34].map(f=>[[.06,.88],[.10,.5],[.5,.9]].map(([a,d])=>{
     const w=Math.round(b.w*f)
     const crop={x:b.x+b.w-w,y:b.y+Math.round(b.h*a),w,h:Math.round(b.h*(d-a))}
     tasks.push(crop);return crop
   }))
   apply.push(()=>{
     const [full,left,right]=readings[0]
     if(readings.some(set=>set.some((p,i)=>p.truncated||p.ocrScore<.91||p.jp!==readings[0][i].jp)))return
     if(full.jp!==left.jp+right.jp||Math.min(left.jp.length,right.jp.length)<2)return
     const family=roman(left.jp),given=roman(right.jp)
     if(family&&given){b.ruby=full.jp;b.literal=given+' '+family}
   })
 }
 if(tasks.length)await vision.ocr(page,tasks)
 for(const run of apply)run()
 corroborateTerms(D.blocks)
}

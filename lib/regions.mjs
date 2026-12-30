import {expand,overlap} from './vision.mjs'
import {verticalBounds} from './reread.mjs'
// A vertical ellipsis above an isolated reaction is often outside the
// detector box. Leave the dots intact and read only the following glyphs.
function followsEllipsis(b,p,W){
 if(b.w<24||b.w>W*.16||b.h<b.w||b.h>3*b.w||b.y<b.w)return false
 for(let x=Math.floor(b.x+b.w*.4);x<=b.x+b.w*.6;x++){
   if(dotRun(b,p,W,x))return true
 }
 return false
}
function dotRun(b,p,W,center){
 const dots=[]
 let bottom
 for(let y=b.y-1;y>=Math.max(0,b.y-3*b.w);y--){
   const i=4*(y*W+center)
   if(p[i]<65){
     bottom??=y
   }else if(bottom!==undefined){
     const height=bottom-y
     if(height>=b.w*.05&&height<=b.w*.28){
       const mid=4*(Math.floor((bottom+y+1)/2)*W+center)
       const edge=4*Math.ceil(height*.7)
       if(p[mid-edge]>165&&p[mid+edge]>165)dots.push(bottom)
     }
     bottom=undefined
   }
 }
 if(dots.length<4||b.y-dots[0]>b.w*.6)return false
 const gaps=dots.slice(1).map((y,i)=>dots[i]-y)
 return Math.max(...gaps)<Math.min(...gaps)*1.4
}
// Group aligned fragments within a single dark balloon. Require a dark
// corridor between fragments so a white panel gutter breaks the chain.
export function joinFragments(blocks,page){
 const W=page.width,H=page.height,p=page.getContext('2d').getImageData(0,0,W,H).data
 for(const b of blocks)if(b.extra&&followsEllipsis(b,p,W)){b.extra=false;b.afterPause=true}
 const extras=blocks.filter(b=>b.extra).sort((a,b)=>a.y-b.y)
 const used=new Set(),merged=[]
 for(const start of extras){
   if(used.has(start))continue
   const group=[start],r={...start}
   for(const b of extras){
     if(used.has(b)||b.y<=r.y||Math.abs(b.x+b.w/2-r.x-r.w/2)>.28*Math.max(r.w,b.w))continue
     const gap=b.y-r.y-r.h
     if(gap<0||gap>Math.min(r.w,b.w)*1.8)continue
     let n=0,dark=0
     for(let y=r.y+r.h;y<b.y;y+=2)for(let x=b.x;x<b.x+b.w;x+=2){
       n++;if(p[4*(y*W+x)]<32)dark++
     }
     if(!n||dark/n<.91)continue
     group.push(b);r.w=Math.max(r.x+r.w,b.x+b.w)-Math.min(r.x,b.x)
     r.x=Math.min(r.x,b.x);r.h=b.y+b.h-r.y
   }
   if(group.length<3||r.h<4*r.w||blocks.some(b=>!b.extra&&overlap(b,r)))continue
   const edge=expand(r,4,W,H)
   let n=0,dark=0
   for(let y=edge.y;y<edge.y+edge.h;y+=3)for(const x of [edge.x,edge.x+edge.w-1]){
     n++;if(p[4*(y*W+x)]<32)dark++
   }
   if(dark/n<.91)continue
   group.forEach(b=>used.add(b));merged.push({...r,extra:false,joined:group.length})
 }
 // A vertical display line can cross artwork without a solid balloon.
 // Require two long runs on one axis and continuous contrasting ink.
 for(const a of extras){
   if(used.has(a)||a.w<16||a.w>W*.1)continue
   const group=[a],r={...a}
   for(const b of extras){
     const gap=b.y-r.y-r.h
     if(used.has(b)||gap<0||gap>1.5*a.w||b.w<a.w*.6||b.w>a.w*1.4||
       Math.abs(b.x+b.w/2-a.x-a.w/2)>.25*a.w)continue
     group.push(b)
     r.w=Math.max(r.x+r.w,b.x+b.w)-Math.min(r.x,b.x)
     r.x=Math.min(r.x,b.x);r.h=b.y+b.h-r.y
   }
   if(group.length<3||r.h<8*r.w||r.h<H*.25||group.filter(b=>b.h>2*b.w).length<2||
     blocks.some(b=>!group.includes(b)&&overlap(b,r)))continue
   let continuous=true
   for(let y=r.y;y+r.w<=r.y+r.h;y+=Math.ceil(r.w/2)){
     let light=0,dark=0
     for(let j=y;j<y+r.w;j++)for(let x=r.x;x<r.x+r.w;x++){
       const v=p[4*(j*W+x)]
       if(v>192)light++
       if(v<64)dark++
     }
     if(Math.min(light,dark)<r.w*r.w*.025){continuous=false;break}
   }
   if(!continuous)continue
   // Long columns lose stroke detail when resized to the square OCR input.
   // Split light type at the widest ink free gap near the middle.
   let start,best=0
   for(let y=r.y+Math.ceil(r.h/3);y<r.y+r.h*2/3;y++){
     let ink=false
     for(let x=r.x;x<r.x+r.w;x++)if(p[4*(y*W+x)]>192){ink=true;break}
     if(!ink)start??=y
     else if(start!==undefined){
       if(y-start>best){best=y-start;r.readCut=Math.round((start+y)/2)}
       start=undefined
     }
   }
   group.forEach(b=>used.add(b));merged.push({...r,extra:false,joined:group.length})
 }
 for(const a of blocks){
   if(a.extra||a.h<4*a.w)continue
   const near=extras.filter(b=>!used.has(b)&&b.y+b.h<=a.y&&a.y-b.y-b.h<a.w*.32&&Math.abs(a.x-b.x)<a.w*.15&&Math.abs(a.w-b.w)<a.w*.2&&b.h<1.3*a.w)
   if(near.length===1){
     const b=near[0];a.h+=a.y-b.y;a.y=b.y;used.add(b)
   }
 }
 return [...blocks.filter(b=>!used.has(b)&&!b.extra),...merged,...extras.filter(b=>!used.has(b))]
}
// Seek a persistent blank vertical gutter between long adjacent columns.
export function columnSplit(b,D,legacy=false){
 const compact=b.h<b.w*1.25
 if(b.extra||b.joined||b.h<b.w*.75||legacy&&compact||b.w*D.s<70||b.h*D.s<130)return [b]
 const w=Math.round(b.w*D.s),h=Math.round(b.h*D.s)
 const x=Math.floor(b.x*D.s+D.ox),y=Math.floor(b.y*D.s+D.oy)
 let lo=0,hi=0,start=0,wide
 const gaps=[]
 for(let i=0;i<w;i++){
   let hits=0
   for(let j=0;j<h;j++)if(D.seg[(y+j)*1024+x+i]>.30)hits++
   if(hits>h*.015){
     // Offset balloons may have one narrow column beside several full ones.
     // Require a large internal gutter and independent, staggered ink bounds.
     if(start>w*.12&&i<w*.88&&i-start>w*(compact?.12:.18)&&(!wide||i-start>wide.width))
       wide={width:i-start,left:start,right:i}
     if(i-start>=3&&start>0)gaps.push([start,i])
     if(i-start>hi-lo&&start>w*.24&&i<w*.76){lo=start;hi=i}
     start=i+1
   }
 }
 if(!legacy&&wide&&(compact||hi-lo<Math.max(5,w*.04))){
   const offset=Math.floor(wide.right/D.s)-2
   const r=verticalBounds({...b,x:b.x+offset,w:b.w-offset},D)
   const l=verticalBounds({...b,w:Math.ceil(wide.left/D.s)+2},D)
   if(Math.min(l.h,r.h)>.3*b.h&&l.y-r.y>.16*b.h&&l.y+l.h>r.y+r.h+(compact?.14*b.h:0))return [r,l]
 }
 if(compact||hi-lo<Math.max(5,w*.04))return [b]
 // Comparable gaps between evenly spaced vertical lines belong to one paragraph.
 if(!legacy&&gaps.length>=2){
   const widths=gaps.map(([a],i)=>a-(gaps[i-1]?.[1]||0)).concat(w-gaps.at(-1)[1])
   const spaces=gaps.map(([a,z])=>z-a)
   if(Math.min(...widths)>.65*Math.max(...widths)&&Math.min(...spaces)>.5*Math.max(...spaces)&&
      Math.max(...spaces)<.5*Math.min(...widths))return [b]
 }
 const mid=Math.round((lo+hi)/2/D.s)
 return [{...b,x:b.x+mid,w:b.w-mid},{...b,w:mid}]
}

// Group separated kana before OCR. Keep columns crossing other text independent.
export function verticalEffects(blocks,page,D){
 const limit=.003*page.width*page.height
 const parts=blocks.filter(b=>b.extra&&b.w*b.h<limit&&Math.min(b.w,b.h)>=10).sort((a,b)=>a.y-b.y)
 const used=new Set(),groups=new Map()
 for(const a of parts){
   if(used.has(a))continue
   const run=[a]
   for(const b of parts){
     const last=run.at(-1),gap=b.y-last.y-last.h
     if(used.has(b)||gap<0||gap>Math.max(a.w,b.w)||Math.max(a.w,b.w)>2.5*Math.min(a.w,b.w))continue
     if(Math.abs(b.x+b.w/2-a.x-a.w/2)<=.6*Math.max(a.w,b.w))run.push(b)
   }
   if(run.length<3)continue
   const x=Math.min(...run.map(b=>b.x)),w=Math.max(...run.map(b=>b.x+b.w))-x
   const h=run.at(-1).y+run.at(-1).h-a.y
   const box={...a,x,w,h,verticalParts:run.length}
   if(h<2*w||h>.28*page.height)continue
   // A diagonal arrangement can wrap around a corner of a nearby balloon.
   // Keep the full field of view for reading and exclude that corner from paint.
   const neighbors=blocks.filter(b=>!run.includes(b)&&overlap(b,box))
   if(neighbors.some(b=>run.some(t=>overlap(t,b))))continue
   // A diagonal word can cross a vacant corner of a dialogue rectangle.
   // Assign that ink once, only when two clear gutters separate the corner.
   for(const b of neighbors){
     if(!D||b.extra||b.x>=x||b.y>=a.y||b.x+b.w>x+w/2||b.y+b.h>a.y+h/2)continue
     const gap=Math.ceil(9/D.s),left=x-gap,top=a.y-gap
     if(left<b.x+b.w*.55||top<b.y+b.h*.55)continue
     let clear=true
     for(let j=top-3;j<b.y+b.h;j++)for(let i=left-3;i<b.x+b.w;i++){
       if((i<=left||j<=top)&&D.seg[Math.floor(j*D.s+D.oy)*1024+Math.floor(i*D.s+D.ox)]>.18)clear=false
     }
     if(clear)(b.cutouts??=[]).push({x:left,y:top,w:w+2*gap,h:h+2*gap})
   }
   box.islands=run.map(({x,y,w,h})=>({x,y,w,h}))
   groups.set(a,box)
   for(const b of run.slice(1))used.add(b)
 }
 return blocks.filter(b=>!used.has(b)).map(b=>groups.get(b)||b)
}

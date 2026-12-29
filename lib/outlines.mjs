export function shapes(page,reverse=false){
 const W=page.width,H=page.height,p=page.getContext('2d').getImageData(0,0,W,H).data
 if(W*H>10e6)return []
 const seen=new Uint8Array(W*H),q=new Int32Array(W*H),out=[]
 for(let i=0;i<seen.length;i++){
   if(reverse)p[i*4]=p[i*4]>=247?0:255
   seen[i]=p[i*4]>100?1:0
 }
 const unit=Math.max(.6,Math.min(W,H)/1150)
 const offsets=[-1,1,-W,W],near=Math.round(unit*2),far=Math.round(unit*4)
 for(let i=0;i<seen.length;i++){
   if(seen[i])continue
   let x=W,y=H,r=0,d=0,n=1
   q[0]=i;seen[i]=1
   for(let j=0;j<n;j++){
     const a=q[j],u=a%W,v=a/W|0
     x=Math.min(x,u);y=Math.min(y,v);r=Math.max(r,u);d=Math.max(d,v)
     const left=u?1:0,right=u<W-1?1:0
     for(let row=v?a-W:a;row<=(v<H-1?a+W:a);row+=W){
       for(let t=row-left;t<=row+right;t++)if(!seen[t]){q[n++]=t;seen[t]=1}
     }
   }
   const w=r-x+1,h=d-y+1
   if(n<14*unit*unit||Math.min(w,h)<3*unit||Math.max(w,h)>275*unit)continue
   let edge=0,light=0,line=0
   for(let j=0;j<n;j++){
     const a=q[j]
     for(const delta of offsets){
       if(p[4*(a+delta)]<=100)continue
       edge++
       if(p[4*(a+delta*near)]>210)light++
       if(p[4*(a+delta*far)]>210)line++
     }
   }
   if(light>.60*edge&&line>.54*edge)out.push({x,y,w,h,n,f:+(light/edge).toFixed(2),g:+(line/edge).toFixed(2),points:q.slice(0,n)})
 }
 return out
}
const area=a=>a.w*a.h
const gap=(a,b)=>Math.max(0,b.x-a.x-a.w,a.x-b.x-b.w,b.y-a.y-a.h,a.y-b.y-b.h)
function bounds(items){
 const x=Math.min(...items.map(a=>a.x)),y=Math.min(...items.map(a=>a.y))
 return {x,y,w:Math.max(...items.map(a=>a.x+a.w))-x,h:Math.max(...items.map(a=>a.y+a.h))-y}
}
const inside=(a,b)=>a.x+a.w/2>=b.x&&a.x+a.w/2<=b.x+b.w&&a.y+a.h/2>=b.y&&a.y+a.h/2<=b.y+b.h
// Reconnect detached voicing marks and large outlined characters next to
// detector fragments. Leave the source coordinates stable for saved edits.
export function outlines(page,blocks){
 const extras=blocks.filter(b=>b.extra&&!b.layout&&!b.corrected&&!b.approved&&!b.sourceEdited&&!b.margin)
 if(!extras.length)return
 const u=Math.max(.6,Math.min(page.width,page.height)/1150),all=shapes(page)
 const safe=all.filter(a=>!blocks.some(b=>(!b.extra||b.corrected||b.layout||b.approved)&&inside(a,b)))
 const major=safe.filter(a=>a.n>420*u*u&&a.f>.71&&a.g>.65&&Math.min(a.w,a.h)>21*u&&Math.max(a.w,a.h)>41*u&&a.n/area(a)>.12)
 const used=new Set()
 for(const b of extras.sort((a,b)=>area(b)-area(a))){
   if(b.fragment)continue
   const parts=major.filter(a=>inside(a,b)&&!used.has(a))
   if(!parts.length)continue
   const neighbor=a=>parts.some(t=>gap(t,a)<Math.min(28*u,.36*Math.max(t.w,t.h)))
   // Only join large outlined strokes with a matching white border.
   for(let i=0;i<3;i++)for(const a of major){
     if(parts.includes(a)||used.has(a)||a.g<.8||!neighbor(a))continue
     const r=bounds([...parts,a])
     if(r.w<page.width*.31&&r.h<page.height*.23)parts.push(a)
   }
   const large=bounds(parts)
   const pad=Math.min(24*u,Math.max(large.h,large.w)*.26)
   const more=safe.filter(a=>!used.has(a)&&!parts.includes(a)&&a.f>.7&&
     (a.g>.62||a.f>.85&&a.h>3*a.w&&inside(a,b)&&gap(a,large)<6*u)&&
     ((inside(a,b)&&a.n>=14*u*u)||(a.n>80*u*u&&gap(large,a)<pad&&a.n/area(a)>.2&&Math.max(a.w,a.h)<.55*Math.max(large.w,large.h))))
   const selected=[...parts,...more]
   for(let j=0;j<3;j++){
     const tail=bounds(selected)
     for(const a of safe){
       if(used.has(a)||selected.includes(a)||a.n/area(a)<.29||a.f<.72||a.g<.6)continue
       if(Math.max(a.w,a.h)<Math.min(32*u,large.h*.38)&&gap(tail,a)<11*u&&
          selected.some(t=>gap(t,a)<11*u&&Math.max(t.w,t.h)<large.h*.43))selected.push(a)
     }
   }
   const r=bounds(selected)
   if(r.w>page.width*.34||r.h>page.height*.28||area(r)<.28*area(b))continue
   const followers=extras.filter(c=>c!==b&&inside(c,r)&&!c.inkBox&&!c.on)
   for(const c of followers)c.fragment=b.index+1
   b.inkBox=r
   b.voicing=selected.some(a=>a.x>=large.x+large.w*.85&&a.y<=large.y+large.h*.28&&a.h>1.5*a.w&&
     selected.some(t=>t!==a&&t.h>1.5*t.w&&Math.abs(t.h-a.h)<a.h*.35&&Math.abs(t.y-a.y)<a.h*.4&&gap(t,a)<a.w))
   Object.defineProperty(b,'inkPixels',{value:selected.flatMap(a=>Array.from(a.points)),configurable:true})
   for(const a of selected)used.add(a)
 }
 // White outlined lettering can be much larger than the detector box.
 // Include detached voicing strokes in the reading before voting on it.
 const missing=extras.filter(b=>!b.inkBox&&!b.fragment&&area(b)>page.width*page.height*.003)
 if(!missing.length)return
 const white=shapes(page,true).filter(a=>a.n>300*u*u&&a.n/area(a)>.12)
 for(const b of missing){
   const core=white.find(a=>inside(a,b)&&a.n>900*u*u&&area(a)>1.3*area(b))
   if(!core)continue
   const marks=white.filter(a=>a!==core&&a.x>core.x+core.w*.8&&a.y<core.y+core.h*.22&&
     a.y>core.y-core.h*.65&&a.h>1.5*a.w&&a.h>core.h*.18&&a.h<core.h*.7&&gap(a,core)<core.w)
   if(marks.length!==2||gap(...marks)>Math.max(...marks.map(t=>t.w))||
     Math.abs(marks[0].h-marks[1].h)>.25*marks[0].h)continue
   const selected=[core,...marks],box=bounds(selected)
   if(blocks.some(a=>a!==b&&(!a.extra||a.on)&&gap(a,box)===0))continue
   b.inkBox=box;b.voicing=true;b.lightOutline=true
   Object.defineProperty(b,'inkPixels',{value:selected.flatMap(a=>Array.from(a.points)),configurable:true})
 }
}

// Extract the separate ink islands inside a light balloon. Exclude long
// contours, screen tones, and any line continuing outside the proposed text.
export function lightInk(p,W,H,b){
 const {x,y,w,h}=b
 if(w>W*.065||h>H*.15||w<12||h<15||x<2||y<2||x+w>=W-2||y+h>=H-2)return
 const mark=new Uint8Array(w*h),points=[]
 let white=0
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const k=((y+j)*W+x+i)*4
   if(p[k]>228)white++
   else if(p[k]<136)mark[j*w+i]=1
 }
 if(white<(h>2*w ? .46 : .56)*w*h)return
 for(let a=0;a<mark.length;a++)if(mark[a]){
   let l=w,r=0,t=h,d=0
   const todo=[a];mark[a]=0
   for(let k=0;k<todo.length;k++){
     const v=todo[k],i=v%w,j=v/w|0
     l=Math.min(l,i);r=Math.max(r,i);t=Math.min(t,j);d=Math.max(d,j)
     for(let m=Math.max(0,j-1);m<=Math.min(h-1,j+1);m++)for(let n=Math.max(0,i-1);n<=Math.min(w-1,i+1);n++){
       if(mark[m*w+n]){todo.push(m*w+n);mark[m*w+n]=0}
     }
   }
   // The final dot of a slanted ellipsis can sit right against the crop
   // edge. Require compact, dark ink and a printed trailing pause.
   const dot=/[・.。…]{2,}$/.test(b.jp)&&t>h*.64&&d-t<w*.25&&r-l<w*.22&&
     todo.length>=.5*(r-l+1)*(d-t+1)&&todo.length>=6&&
     todo.some(v=>p[4*((y+(v/w|0))*W+x+v%w)]<65)
   if(!dot&&(todo.length<3||todo.length<5&&l>w*.78||d-t>h*.55||r-l>w*.87||l===0||r===w-1||
      (t===0||d===h-1)&&(d-t>w*.35||todo.length<2.8*(d-t))||
      (l+r)/2>w*.76&&d-t>w*.45||
      (l+r)/2<w*.12||(l+r)/2>w*.88||d-t>w*.8&&todo.length<2.6*(d-t)))continue
   for(const v of todo)points.push((y+(v/w|0))*W+x+v%w)
 }
 if(points.length<.05*w*h||points.length>.4*w*h)return
 return points
}
// The model can see more context than it may change. Clip the close
// reading to a rectangle around the actual strokes. Keep adjacent text
// outside the padding without cutting through any part of the target.
export function effectCrop(page,b,blocks){
 const ink=b.inkBox||b
 const pad=Math.max(2,Math.ceil(Math.min(ink.w,ink.h)*.09))
 let left=Math.max(0,ink.x-pad),top=Math.max(0,ink.y-pad)
 let right=Math.min(page.width,ink.x+ink.w+pad),bottom=Math.min(page.height,ink.y+ink.h+pad)
 for(const other of blocks){
   if(other===b||other.fragment===b.index+1)continue
   const c=other.inkBox||other
   if(c.y<bottom&&c.y+c.h>top){
     if(c.x+c.w<=ink.x)left=Math.max(left,c.x+c.w)
     if(c.x>=ink.x+ink.w)right=Math.min(right,c.x)
   }
   if(c.x<right&&c.x+c.w>left){
     if(c.y+c.h<=ink.y)top=Math.max(top,c.y+c.h)
     if(c.y>=ink.y+ink.h)bottom=Math.min(bottom,c.y)
   }
 }
 return {x:left,y:top,w:right-left,h:bottom-top}
}

// Remove unused padding from the actual write area. Protect other
// balloons and preserve the original coordinates used by the editor.
export function trimRepair(r,map,b,blocks){
 let left=r.w,top=r.h,right=-1,bottom=-1
 const neighbors=blocks.filter(a=>a!==b&&(!a.extra||a.on||a.corrected)&&
   a.x<r.x+r.w&&a.x+a.w>r.x&&a.y<r.y+r.h&&a.y+a.h>r.y)
 for(let y=0;y<r.h;y++)for(let x=0;x<r.w;x++){
   const k=y*r.w+x
   if(!map[k])continue
   if(neighbors.some(a=>x+r.x>=a.x&&x+r.x<a.x+a.w&&y+r.y>=a.y&&y+r.y<a.y+a.h&&
      !a.cutouts?.some(c=>x+r.x>=c.x&&x+r.x<c.x+c.w&&y+r.y>=c.y&&y+r.y<c.y+c.h))){
     map[k]=0
     continue
   }
   left=Math.min(left,x);top=Math.min(top,y)
   right=Math.max(right,x);bottom=Math.max(bottom,y)
 }
 if(right<left)return
 // Keep the original sampling window for LaMa. Moving the window
 // changes the texture it infers, even with identical masked pixels.
 b.repairPixels=map.reduce((sum,v)=>sum+v,0)
 b.erase={x:r.x+left,y:r.y+top,w:right-left+1,h:bottom-top+1}
 return map
}

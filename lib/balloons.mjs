import {createCanvas} from '@napi-rs/canvas';
import './lettering.js';
const measure=createCanvas(8,8).getContext('2d');
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];

// Measure the white interior from the original ink, rejecting open margins.
// Use a separate line of sight for each row so a narrow tail cannot set the width.
export function balloonBox(p,W,H,b,blocks,base){
 if(!b.on||b.extra||b.layout||b.manual||b.angle||b.reverse||b.margin||
    !['white','LaMa','diffusion'].includes(b.method)||!b.en||!b.box||Math.min(b.w,b.h)<13)return;
 const white=(x,y)=>{
   if(x<0||x>=W||y<0||y>=H)return false;
   const i=(y*W+x)*4;
   return p[i]>155&&p[i+1]>155&&p[i+2]>155;
 };
 const cx=Math.round(b.x+b.w/2),cy=Math.round(b.y+b.h/2);
 const dx=Math.round(Math.min(W*.36,Math.max(b.w*1.35,b.h*.8,45*base)));
 const dy=Math.round(Math.min(H*.3,Math.max(b.h*1.25,b.w,48*base)));
 const samples=[];
 for(let y=cy-Math.floor(b.h*.25);y<=cy+b.h*.25;y+=Math.max(1,Math.floor(b.h/18))){
   if(!white(cx,y))continue;
   let l=cx,r=cx;
   while(l>cx-dx&&white(l-1,y))l--;
   while(r<cx+dx&&white(r+1,y))r++;
   if(r-l>=b.w*.52&&l>cx-dx&&r<cx+dx)samples.push([l,r]);
 }
 if(samples.length<4)return;
 const L=median(samples.map(t=>t[0])),R=median(samples.map(t=>t[1]));
 if(R-L<23||R-L>Math.max(b.w*4,b.h*1.5))return;
 const columns=[];
 for(let x=L;x<=R;x++){
   if(!white(x,cy))continue;
   let t=cy,u=cy;
   while(t>cy-dy&&white(x,t-1))t--;
   while(u<cy+dy&&white(x,u+1))u++;
   if(t>cy-dy&&u<cy+dy&&u-t>b.h*.4)columns.push({x,t,u});
 }
 if(columns.length<(R-L)*.48)return;
 const neighbors=blocks.filter(o=>o!==b&&o.on&&o.box).map(o=>{
   const {x,y,w,h}=o.box;
   return {x,y,w:o.angle?h:w,h:o.angle?w:h};
 });
 const room=box=>!neighbors.some(o=>Math.abs(box.x-o.x)*2<box.w+o.w+4&&Math.abs(box.y-o.y)*2<box.h+o.h+4);
 function best(left,right,text){
   const slice=columns.filter(c=>c.x>=left&&c.x<=right),width=right-left;
   if(slice.length<width*.48||width<22)return;
   const top=median(slice.map(c=>c.t)),bottom=median(slice.map(c=>c.u));
   const mid=(top+bottom)/2,X=Math.round((left+right)/2),Y=Math.round(mid);
   if(bottom-top<24||!white(X,Y))return;
   const pad=Math.max(4,Math.min(14,Math.round(width*.055)));
   let l=left,r=right,choice,score=-1;
   const step=Math.max(2,Math.round((bottom-top)/30));
   for(let h=0;h<=(bottom-top)*.57;h++){
     for(const y of [Y-h,Y+h]){
       if(!white(X,y)){l=r=X;break;}
       let a=X,d=X;
       while(a>l&&white(a-1,y))a--;
       while(d<r&&white(d+1,y))d++;
       l=Math.max(l,a);r=Math.min(r,d);
     }
     if(r-l<pad*2+10)break;
     if(h%step||h<pad+7)continue;
     const box={x:(l+r)/2,y:Y,w:r-l-2*pad,h:2*(h-pad)};
     if(!room(box))continue;
     const fit=globalThis.MangaLetter.fit(measure,{...b,en:text,box},base);
     const rank=fit.size+Math.min(1,box.w*box.h/(width*(bottom-top)))-Math.abs(box.x-X)/width;
     if(rank>score){choice={box,size:fit.size};score=rank;}
   }
   return choice;
 }
 // For staggered vertical lobes the centre of one lobe can be outside
 // the other. Fit each half against the actual scan lines.
 if(b.h>1.65*b.w&&b.en.length>40){
   function section(from,to){
     const rows=[]
     for(let j=Math.round(b.h*from);j<b.h*to;j++){
       const y=b.y+j
       if(!white(cx,y))continue
       let l=cx,r=cx
       while(l>cx-dx&&white(l-1,y))l--
       while(r<cx+dx&&white(r+1,y))r++
       if(l>cx-dx&&r<cx+dx&&r-l>b.w*.35)rows.push({l,r,y})
     }
     if(rows.length<(to-from)*b.h*.8)return
     // Ignore isolated ink flecks and the pointed ends of the balloon.
     const edge=(field,q)=>rows.map(a=>a[field]).sort((a,b)=>a-b)[Math.floor(rows.length*q)]
     const left=edge('l',.90),right=edge('r',.10)
     const w=right-left-10,h=rows.at(-1).y-rows[0].y-10
     if(w<30||h<35)return
     const box={x:(left+right)/2,y:(rows[0].y+rows.at(-1).y)/2,w,h}
     if(room(box))return box
   }
   const a=section(.02,.44),z=section(.56,.98)
   if(a&&z&&Math.abs(a.x-z.x)>b.w*.20){
     let score=0,parts
     const words=b.en.trim().split(/\s+/)
     for(let i=1;i<words.length;i++){
       const pair=[{box:a,en:words.slice(0,i).join(' ')},{box:z,en:words.slice(i).join(' ')}]
       const sizes=pair.map(part=>globalThis.MangaLetter.fit(measure,{...b,...part},base).size)
       const rank=Math.min(...sizes)+(/[.!?…]$/.test(pair[0].en)?2:0)
       if(rank>score&&Math.min(...sizes)>=11*base){parts=pair;score=rank}
     }
     if(parts){b.lobes=parts;b.lobeFrame=JSON.stringify(b.box);b.outline=false;return}
   }
 }
 const whole=best(L,R,b.en);
 // Joined lobes have opposing indentations near the middle. Preserve
 // Japanese right to left order and break English at a clause boundary.
 if(R-L>100*base&&b.en.length>36&&b.w>b.h*.72){
   const side=(a,z)=>columns.filter(c=>c.x>=L+(R-L)*a&&c.x<=L+(R-L)*z);
   const one=side(.14,.32),two=side(.68,.86),center=side(.34,.66);
   if(one.length&&two.length&&center.length){
     const leftTop=median(one.map(c=>c.t)),rightBottom=median(two.map(c=>c.u));
     const cut=center.reduce((a,c)=>c.u-c.t<a.u-a.t?c:a);
     const rightTop=median(two.map(c=>c.t)),leftBottom=median(one.map(c=>c.u));
     const shifted=leftTop-rightTop>b.h*.22&&leftBottom-rightBottom>b.h*.06&&cut.t-rightTop>b.h*.25&&cut.u>rightBottom;
     if(shifted||cut.t-leftTop>b.h*.08&&rightBottom-cut.u>b.h*.08||
        cut.t-median(two.map(c=>c.t))>b.h*.19&&median(one.map(c=>c.u))-cut.u>b.h*.13){
       const words=b.en.trim().split(/\s+/);
       let split,score=0;
       for(let i=1;i<words.length;i++){
         const first=words.slice(0,i).join(' '),last=words.slice(i).join(' ');
         if(Math.min(first.length,last.length)<b.en.length*.25)continue;
         const x=best(cut.x+1,R,first),y=best(L,cut.x-1,last);
         if(!x||!y)continue;
         const rank=Math.min(x.size,y.size)+(/[.!?…]$/.test(first)?2:0);
         if(rank>score){split=[{box:x.box,en:first},{box:y.box,en:last}];score=rank;}
       }
       if(split&&score>=Math.max(10*base,(whole?.size||0)*.85)){
         b.lobes=split;b.box={x:(L+R)/2,y:cy,w:R-L,h:b.h};b.lobeFrame=JSON.stringify(b.box);b.outline=false;return;
       }
     }
   }
 }
 if(!whole||whole.size<Math.max(8,10*base))return;
 const old=globalThis.MangaLetter.fit(measure,b,base);
 const inside=b.box.x-b.box.w/2>=L&&b.box.x+b.box.w/2<=R;
 if(inside&&whole.size<old.size*.84){
   let clear=true
   for(let j=Math.floor(b.box.y-b.box.h/2);clear&&j<=b.box.y+b.box.h/2;j+=2)
     for(let i=Math.floor(b.box.x-b.box.w/2);i<=b.box.x+b.box.w/2;i+=2)
       if(!white(i,j)){clear=false;break}
   if(clear)return;
 }
 if(Math.abs(whole.box.y-cy)>b.h*.42||Math.abs(whole.box.x-cx)>b.w*.6)return;
 b.box=whole.box;b.outline=false;
}

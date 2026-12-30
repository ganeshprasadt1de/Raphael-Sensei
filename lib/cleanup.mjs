import {lightInk,trimRepair} from './outlines.mjs'
import {tile} from './repair-process.mjs';
import {cache,digest} from './cache.mjs';
import {createCanvas} from '@napi-rs/canvas';
import {Tensor} from 'onnxruntime-node';
import {expand,clamp,planar,overlap} from './vision.mjs';

const inset=(r,n)=>({x:r.x+n,y:r.y+n,w:r.w-2*n,h:r.h-2*n});
const center=r=>[r.x+r.w/2,r.y+r.h/2];
const isWhite=(p,i)=>p[i]>238&&p[i+1]>238&&p[i+2]>238;
const isBlack=(p,i)=>p[i]<17&&p[i+1]<17&&p[i+2]<17;
function whiteness(p,W,r,ring=false,test=isWhite) {
  let total=0,k=0;
  for(let y=r.y;y<r.y+r.h;y++){
    const side=ring && y>r.y+1 && y<r.y+r.h-2;
    for(let x=r.x;x<r.x+r.w;x++){
      if(side&&x>r.x+1&&x<r.x+r.w-2){x=r.x+r.w-3;continue;}
      total++;k+=Number(test(p,4*(x+y*W)));
    }
  }
  return k/Math.max(1,total);
}
// Grow toward free white space without crossing an outline or a neighbouring block.
export function safeBox(p,W,H,b,all,test=isWhite){
  const [cx,cy]=center(b),X=Math.floor(cx);
  const maxW=Math.max(b.w*1.35,Math.min(b.w*4.4,b.h*1.9,W*.28));
  const maxH=Math.max(b.h*1.5,Math.min(b.w*1.5,b.h*3.6,H*.22));
  const others=all.filter(a=>a!==b&&a.erase);
  const pad=clamp(Math.round(Math.min(b.w,b.h)*.075),4,14);
  const left=clamp(Math.floor(cx-maxW*.68),0,X),right=clamp(Math.round(cx+maxW*.68),X,W-1);
  const low=Math.max(0,Math.floor(cy-maxH*.68)),high=Math.min(H-1,Math.ceil(cy+maxH*.68));
  const limits=[];
  for(let y=low;y<=high;y++){
    let L=X,R=X;
    while(L>left&&test(p,4*(y*W+L-1)))L--;
    while(R<right&&test(p,4*(y*W+R+1)))R++;
    for(const o of others){
      const r=o.erase;if(y<r.y||y>r.y+r.h)continue;
      if(r.x+r.w<X)L=Math.max(L,r.x+r.w+pad);
      else if(r.x>X)R=Math.min(R,r.x-pad);
      else {L=R=X;}
    }
    limits[y-low]=[L,R];
  }
  let best={x:cx,y:cy,w:b.w,h:b.h},score=0;
  const step=Math.max(2,Math.round(maxH/45));
  for(let offset of [0,-.045,.045,-.09,.09]) {
    const Y=Math.round(cy+offset*b.h);
    for(let half=Math.max(7,Math.floor(b.h*.25));half<=maxH/2;half+=step){
      if(Y-half<low||Y+half>high)break;
      let L=left,R=right;
      for(let y=Y-half;y<=Y+half;y++){
        const [l,r]=limits[y-low];L=Math.max(l,L);R=Math.min(r,R);
      }
      const w=Math.min(R-L-2*pad,maxW),h=half*2-2*pad;
      if(w<13||h<13)continue;
      const x=clamp(cx,L+pad+w/2,R-pad-w/2);
      const v=w*Math.pow(h,.79)/(1+Math.abs(x-cx)/w*.32+Math.abs(offset)*.65);
      if(v>score){best={x:Math.round(x),y:Y,w:Math.floor(w),h:Math.floor(h)};score=v;}
    }
  }
  return best;
}
// A curved balloon can cross the corner of the rectangular mask. Keep
// ink connected to its perimeter and clean only isolated printed strokes.
export function paperInk(p,W,r,map){
 const {x,y,w,h}=r
 const offset=whiteness(p,W,r,true)<.85
 if(Math.min(w,h)<30||w*h>350000||whiteness(p,W,r)<.6||offset&&h<1.4*w)return
 const seen=new Uint8Array(w*h),queue=new Int32Array(w*h)
 let total=0,covered=0,tail=0
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const k=j*w+i,at=4*((y+j)*W+x+i)
   if(isWhite(p,at))continue
   if(Math.max(p[at],p[at+1],p[at+2])-Math.min(p[at],p[at+1],p[at+2])>15)return
   if(!i||!j||i===w-1||j===h-1){queue[tail++]=k;seen[k]=2}
   else seen[k]=1
 }
 for(let n=0;n<tail;n++){
   const k=queue[n],i=k%w
   if(!offset&&map[k]&&i>1&&i<w-2&&k>=2*w&&k<(h-2)*w)return
   if(!offset&&i>w*.18&&i<w*.82&&k>w*h*.18&&k<w*h*.82)return
   for(let dx=Math.max(-i,-1);dx<=Math.min(1,w-i-1);dx++)for(let dy=-1;dy<=1;dy++){
     const next=k+dx+dy*w
     if(seen[next]===1){seen[next]=2;queue[tail++]=next}
   }
 }
 for(let i=0;i<seen.length;i++)if(seen[i]===1){total++;covered+=map[i]}
 if(offset){
   // For two staggered lobes, require isolated ink in opposite
   // quadrants and white space between the strokes and the rim.
   let high=0,low=0,topX=0,bottomX=0,edge=0
   for(let i=0;i<seen.length;i++)if(seen[i]===1){
     const x=i%w,y=Math.floor(i/w)
     if(x<=1||y<=1||x>=w-2||y>=h-2)edge++
     if(y<h*.38){high++;topX+=x}
     if(y>h*.62){low++;bottomX+=x}
   }
   if(edge>total*.01||Math.min(high,low)<total*.12||
      topX/high<w*.6||bottomX/low>w*.4)return
 }
 if(total<w*h*.035||covered<total*.985)return
 return seen
}


function bitmap(r,D,threshold,radius,points,W){
  const {s,ox,oy,seg}=D;
  const map=new Uint8Array(r.w*r.h);
  if(points){
    for(const i of points)map[((i/W|0)-r.y)*r.w+i%W-r.x]=1
  }else for(let y=0;y<r.h;y++){
    let idx=clamp(Math.floor((y+r.y+.5)*s+oy),0,1023)*1024;
    for(let x=0;x<r.w;x++){
      let i=idx+clamp(Math.floor((x+r.x+.5)*s+ox),0,1023);
      if(seg[i]>threshold)map[y*r.w+x]=1;
    }
  }
  // Square dilation with sliding sums in two passes.
  const h=new Uint8Array(map.length);
  for(let y=0;y<r.h;y++){
    let sum=0;
    for(let x=-radius;x<r.w;x++){
      if(x+radius<r.w)sum+=map[y*r.w+x+radius];
      if(x>radius)sum-=map[y*r.w+x-radius-1];
      if(x>=0)h[y*r.w+x]=sum>0;
    }
  }
  for(let x=0;x<r.w;x++){
    let sum=0;
    for(let y=-radius;y<r.h;y++){
      if(y+radius<r.h)sum+=h[(y+radius)*r.w+x];
      if(y>radius)sum-=h[(y-radius-1)*r.w+x];
      if(y>=0)map[y*r.w+x]=sum>0;
    }
  }
  return map;
}
async function neuralFill(page,vision,patches,pixels,options){
  const W=page.width,H=page.height,A=512*512;
  // Small regions fit a 256 px tile at native resolution. Reserve
  // a full model input for larger regions.
  let batch=1;
  for(let start=0;start<patches.length;start+=batch){
    batch=vision.opts.profile==='quality'?Math.max(1,patches.slice(start,start+4).filter(({r})=>Math.max(r.w,r.h)*1.68+20<=256).length):4;
    const group=patches.slice(start,start+batch),S=group.length===1?512:256;
    // A tile depends on every patch packed inside it, but never on another
    // tile. Replay only masked RGB values in their original drawing order.
    const store=options.cacheDir&&options.id&&cache(options.cacheDir,'repair',
      [options.id,W,H,S,group.map(({r,map,span})=>[r,span,digest(map)])],['models/lama-manga.onnx'])
    const saved=store?.get()
    if(saved){
      const rgb=Buffer.from(saved,'base64')
      let count=0
      for(const {map} of group)for(const bit of map)if(bit)count+=3
      if(count===rgb.length){
        let offset=0
        for(const {r,map} of group)for(let i=0;i<map.length;i++)if(map[i]){
          const at=4*((r.y+Math.floor(i/r.w))*W+r.x+i%r.w)
          for(let k=0;k<3;k++)pixels[at+k]=rgb[offset++]
        }
        continue
      }
    }
    const c=createCanvas(512,512),ctx=c.getContext('2d'),m=createCanvas(512,512),g=m.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,512,512);ctx.imageSmoothingQuality='high';
    const locations=group.map(({r,map,span},i)=>{
      const d=Math.min(W,H,Math.ceil(span*1.68+20));
      const u=Math.min(W,Math.max(d,r.w+12)),v=Math.min(H,Math.max(d,r.h+12));
      const a=clamp(Math.round(r.x+(r.w-u)/2),0,W-u),b=clamp(Math.round(r.y+(r.h-v)/2),0,H-v);
      const dx=(i%2)*S,dy=(i>>1)*S;
      ctx.drawImage(page,a,b,u,v,dx,dy,S,S);
      const local=createCanvas(r.w,r.h),lc=local.getContext('2d'),im=lc.createImageData(r.w,r.h);
      for(let j=0;j<map.length;j++)im.data[4*j+3]=255*map[j];lc.putImageData(im,0,0);
      g.drawImage(local,dx+(r.x-a)*S/u,dy+(r.y-b)*S/v,r.w*S/u,r.h*S/v);
      return {a,b,u,v,dx,dy};
    });
    const data=planar(ctx,512,512),mask=new Float32Array(A),alpha=g.getImageData(0,0,512,512).data;
    for(let i=0;i<A;i++)if(alpha[4*i+3]>16){mask[i]=1;data[i]=data[i+A]=data[i+2*A]=0;}
    const {output}=await tile(vision,{image:new Tensor('float32',data,[1,3,512,512]),mask:new Tensor('float32',mask,[1,1,512,512])});
    const rgb=store&&Buffer.allocUnsafe(group.reduce((sum,j)=>sum+j.map.length*3,0))
    let offset=0
    group.forEach(({r,map},i)=>{
      const {a,b,u,v,dx,dy}=locations[i];
      for(let y=0;y<r.h;y++)for(let x=0;x<r.w;x++)if(map[y*r.w+x]){
        const q=dx+clamp(Math.floor((r.x+x+.5-a)*S/u),0,S-1)+512*(dy+clamp(Math.floor((r.y+y+.5-b)*S/v),0,S-1));
        const p=4*((y+r.y)*W+x+r.x);
        for(let k=0;k<3;k++){
          pixels[p+k]=clamp(output.data[q+k*A]*255,0,255)
          if(rgb)rgb[offset++]=pixels[p+k]
        }
      }
    });
    output.dispose();
    if(store)store.put(rgb.subarray(0,offset).toString('base64'))
  }
}
// A vertical caption on a smooth gradient can leave a white halo after
// inpainting. Interpolate only if both margins follow the same gradient.
export function gradientPaper(p,W,H,r){
 const {x,y,w,h}=r
 if(x<4||y<2||x+w+4>W||y+h+2>H||h<3*w||w<15)return false
 const rows=[]
 for(let j=y-2;j<y+h+2;j++){
   const sides=[]
   // The edge of a panel can run diagonally past the text.
   // Retreat to a clean strip on that row without crossing the centre.
   let right=x+w
   for(const start of [x-4,x+w]){
     const values=[]
     if(start===x+w){
       while(right>x+w*.68){
         let clear=true
         for(let u=right;u<right+4;u++)if(Math.abs(p[4*(j*W+u)]-sides[0])>12)clear=false
         if(clear)break
         right--
       }
       if(right<=x+w*.68)return false
     }
     const edge=start===x+w?right:start
     for(let i=edge;i<edge+4;i++){
       const k=(j*W+i)*4
       if(Math.max(p[k],p[k+1],p[k+2])-Math.min(p[k],p[k+1],p[k+2])>8)return false
       values.push(p[k])
     }
     values.sort((a,b)=>a-b)
     if(values[3]-values[0]>18)return false
     sides.push((values[1]+values[2])/2)
   }
   if(Math.min(...sides)<155||Math.abs(sides[0]-sides[1])>15||
      rows.length&&sides.some((v,i)=>Math.abs(v-rows.at(-1)[i])>9))return false
   if(j<y||j>=y+h)for(let i=x;i<x+w;i++)if(Math.abs(p[4*(j*W+i)]-sides[0])>16)return false
   rows.push([...sides,right-x])
 }
 if(Math.abs(rows[0][0]-rows.at(-1)[0])<20)return false
 for(let j=0;j<h;j++)for(let i=0;i<rows[j+2][2];i++){
   const [l,v]=rows[j+2],k=4*((y+j)*W+x+i)
   p.fill(Math.round(l+(v-l)*(i+2)/(w+4)),k,k+3)
 }
 return true
}
// White display lettering has closed counters inside a heavy black stroke.
// Measure the enclosed ink separately from large white areas in the artwork.
function outlinedInk(p,W,r,b){
 const {x,y,w,h}=r,mask=new Uint8Array(w*h),points=[],protect=[]
 const size=Math.sqrt(b.w*b.h/Math.max(1,b.jp.length))
 let count=0
 for(let i=0;i<mask.length;i++)mask[i]=p[4*((y+(i/w|0))*W+x+i%w)]<80?1:0
 for(let i=0;i<mask.length;i++){
   if(mask[i]>1)continue
   const color=mask[i],q=[i];mask[i]=2
   let border=false
   for(let j=0;j<q.length;j++){
     const k=q[j]
     if(k%w===0||k%w===w-1||k<w||k>=w*(h-1)){border=true;continue}
     for(const z of [k-1,k+1,k-w,k+w])if(mask[z]===color){mask[z]=2;q.push(z)}
   }
   if(border||q.length<.002*size*size)continue
   if(color&&q.length<.12*size*size)continue
   if(!color)count++
   const target=!color&&q.length>size*size?protect:points
   for(const k of q)target.push((y+(k/w|0))*W+x+k%w)
 }
 if(count>=b.jp.length&&points.length>.23*b.w*b.h&&points.length<.78*b.w*b.h){
   const keep=bitmap(r,{},0,Math.ceil(size*.105),protect,W)
   const area=bitmap(r,{},0,Math.ceil(size*.26),points,W)
   for(let i=0;i<area.length;i++)if(keep[i])area[i]=0
   return area
 }
}
export async function clean(page,D,vision,options){
  const W=page.width,H=page.height,blocks=D.blocks;
  const out=createCanvas(W,H),g=out.getContext('2d'),im=page.getContext('2d').getImageData(0,0,W,H),p=im.data;
  const patches=[],flat=[];
  for(const b of blocks){
    b.style=b.extra?'effect':'dialogue';b.scale=1;b.angle=0;b.fill='auto';
    const rad=clamp(Math.round(1.7/D.s),2,7);
    const r=expand(b,rad+2,W,H);b.erase=r;
    if(b.display){b.method='subtitle';b.fill='keep';continue}
    if(b.margin&&b.on){b.method='margin';b.erase={x:b.x,y:b.y,w:b.w,h:b.h};for(let y=b.y;y<b.y+b.h;y++)p.fill(255,4*(y*W+b.x),4*(y*W+b.x+b.w));continue;}
    if(!b.on&&!options.paintExtras){b.method='original';b.fill='keep';continue;}
    if(!b.extra&&b.ocrScore>.85&&b.h>4*b.w&&/^[●◆■○◇]/u.test(b.jp)){
      const strip=expand(b,rad+4,W,H)
      if(!blocks.some(a=>a!==b&&a.on&&overlap(a,strip))&&gradientPaper(p,W,H,strip)){
        b.method='gradient';b.erase=strip;b.angle=90
        continue
      }
    }
    if(b.caption&&b.banner){
      // A white vertical title can share a detection with nearby speed lines.
      // Locate the sustained column of light ink and its dark halo.
      const cols=new Uint32Array(b.w)
      for(let y=b.y;y<b.y+b.h;y++)for(let x=0;x<b.w;x++){
        if(isWhite(p,4*(y*W+b.x+x)))cols[x]++
      }
      const l=cols.findIndex(n=>n>.13*b.h),u=cols.findLastIndex(n=>n>.13*b.h)
      if(l>=0&&u-l>=10&&u-l<b.w*.7){
        let rows=0,darkRows=0
        for(let y=b.y;y<b.y+b.h;y++){
          let light=false,dark=false
          for(let x=l;x<=u;x++){
            const offset=4*(y*W+b.x+x)
            light ||= isWhite(p,offset)
            dark ||= p[offset]<65
          }
          if(light)rows++
          if(light&&dark)darkRows++
        }
        if(rows>.63*b.h&&darkRows>.55*b.h){
          const pad=Math.ceil((u-l)*.38)
          const strip=expand({x:b.x+l,y:b.y,w:u-l+1,h:b.h},pad,W,H)
          const map=trimRepair(strip,new Uint8Array(strip.w*strip.h).fill(1),b,blocks)
          if(map){
            b.captionCenter=b.x+(l+u)/2
            b.method='LaMa';b.outline=true;b.reverse=true;b.erase=strip
            b.flags.push('Inspect background');patches.push({r:strip,map,b});continue
          }
        }
      }
    }
    if(b.islands){
      // The detector often sees only the middle of a brush stroke. Use the
      // original ink in each island, keeping the spaces between glyphs intact.
      const points=[]
      const pad=Math.max(2,Math.round(4/D.s))
      for(const part of b.islands){
        const area=expand(part,Math.min(pad,Math.ceil(Math.min(part.w,part.h)*.16)),W,H)
        for(let y=area.y;y<area.y+area.h;y++)for(let x=area.x;x<area.x+area.w;x++){
          if(p[4*(y*W+x)]<135)points.push(y*W+x)
        }
      }
      if(!points.length){b.on=false;b.method='original';b.flags.push('No ink');continue}
      b.inkBox=expand(b,pad,W,H)
      Object.defineProperty(b,'inkPixels',{value:points,configurable:true})
    }
    if(b.confirmedReading){
      const area=expand(b,Math.ceil(.14*Math.min(b.w,b.h)),W,H)
      const outlined=outlinedInk(p,W,area,b)
      if(outlined){
        const map=trimRepair(area,outlined,b,blocks)
        if(map){
          b.method='LaMa';b.outline=true;b.reverse=false;b.flags.push('Inspect background')
          patches.push({r:area,map,b});continue
        }
      }
    }
    let ink=b.extra&&!b.inkBox&&lightInk(p,W,H,b)
    if(ink&&b.h<1.6*b.w&&b.ocrScore>.94){
      // A detached final kana may touch the OCR boundary. Trace its
      // complete contour with padding, but keep only interior pixels.
      const padded=lightInk(p,W,H,{...expand(b,rad+3,W,H),jp:b.jp})
      if(padded)ink=[...new Set([...ink,...padded.filter(i=>i%W>=b.x&&i%W<b.x+b.w&&
        (i/W|0)>=b.y&&(i/W|0)<b.y+b.h)])]
    }
    if(ink){
      // Light ink islands identify strokes, not the paper behind them.
      // Let the same inpainting model continue lines across the mask.
      const map=trimRepair(r,bitmap(r,D,0,Math.max(2,rad+1),ink,W),b,blocks)
      if(!map){b.on=false;b.method="original";b.flags.push("No clear repair area");continue}
      b.method='LaMa';b.outline=true;b.reverse=false;b.flags.push('Inspect background')
      patches.push({r,map,b})
      continue
    }
    const dark=!b.extra && whiteness(p,W,r,false,isBlack)>.52 && whiteness(p,W,r,true,isBlack)>.973;
    const bright=!b.extra && whiteness(p,W,r)>.52 && whiteness(p,W,r,true)>.973;
    if(dark){
      // A sustained vowel is often a narrow white line excluded by segmentation.
      let end=r.y+r.h;
      for(let y=end;y<H&&b.h>2*b.w&&y<end+H*.55;y++){
        let first=r.w,last=-1,ink=0;
        for(let x=Math.floor(r.w*.18);x<r.w*.82;x++)if(p[4*(y*W+r.x+x)]>80){first=Math.min(first,x);last=x;ink++}
        if(!ink&&y-r.y-r.h<r.w*.28)continue;
        if(!ink||last-first>r.w*.23||Math.abs((last+first)/2-r.w/2)>r.w*.2)break;
        r.h=y-r.y+1;
      }
      if(r.h>b.h+rad*2+8)b.h=r.h-rad-2;
      b.method='black';b.reverse=true;flat.push({r:{...r,h:end-r.y},value:0});
      for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++){
        if(y>=end && Math.abs(x-r.x-r.w/2)>r.w*.32)continue;
        const i=4*(y*W+x);p[i]=p[i+1]=p[i+2]=0;
      }
    }else if(bright){
      b.method='white';flat.push({r,value:255});
      if(b.tail){
        const t=b.tail
        flat.push({r:t,value:255})
        for(let y=t.y;y<t.y+t.h;y++)p.fill(255,4*(y*W+t.x),4*(y*W+t.x+t.w))
        b.erase={...r,h:t.y+t.h-r.y}
      }
      for(let y=r.y;y<r.y+r.h;y++)p.fill(255,4*(y*W+r.x),4*(y*W+r.x+r.w));
    }else{
      // On patterned art, furigana and white outlines extend past the
      // detected ink. Preserve the smaller radius near flat balloon rims.
      const rim=whiteness(p,W,r,true);
      const outlined=!b.extra&&rim<.60&&whiteness(p,W,r)>rim+.08&&whiteness(p,W,r,false,isBlack)<=.60;
      const radius=outlined?clamp(Math.round(4/D.s),rad,12):rad;
      if(radius>rad)Object.assign(r,expand(b,radius+2,W,H));
      const points=b.extra&&b.inkBox&&b.inkPixels
      const hollow=points&&points.length<.23*b.inkBox.w*b.inkBox.h
      const spread=points?Math.max(rad,Math.round(Math.min(W,H)*(hollow ? .010 : .006))):radius
      if(points)Object.assign(r,expand(b.inkBox,spread+1,W,H))
      // Small effects printed on screen tone often have a white halo.
      // Cover the rim around detached voicing marks as well as the ink.
      const halo=b.extra&&!points&&(b.effectOCR||b.repeatedEffect)&&rim<.6&&b.w<.09*W
      if(halo)Object.assign(r,expand(b,rad+5,W,H))
      let map=bitmap(r,D,b.extra ? .39 : .18,halo?rad+3:spread,points,W);
      let paper
      if(!b.extra&&!b.margin&&b.ocrScore>=.85){
        const outer=expand(b,rad+8,W,H)
        // Adjacent columns can meet at a corner. Expand only on the
        // free sides, keeping the shared boundary at its original position.
        for(const t of blocks){
          if(t===b||!t.on||!overlap(t,outer)||overlap(t,b))continue
          if(t.x+t.w<=b.x){outer.w-=b.x-outer.x;outer.x=b.x}
          else if(t.x>=b.x+b.w)outer.w=b.x+b.w-outer.x
          else if(t.y+t.h<=b.y){outer.h-=b.y-outer.y;outer.y=b.y}
          else if(t.y>=b.y+b.h)outer.h=b.y+b.h-outer.y
        }
        // Segmentation can stop inside the first or last glyph. Only
        // extend a white fill through a clear rim away from other text.
        if(rim>.85&&whiteness(p,W,outer,true)>.995&&whiteness(p,W,outer)>.65&&
           !blocks.some(t=>t!==b&&t.on&&overlap(t,outer))){
          Object.assign(r,outer)
          b.method='white';flat.push({r,value:255})
          for(let y=r.y;y<r.y+r.h;y++)p.fill(255,4*(y*W+r.x),4*(y*W+r.x+r.w))
          continue
        }
        const area=expand(b,rad+4,W,H)
        // Leave room for complete outer strokes before tracing the rim.
        for(const candidate of [area,r]){
          const support=bitmap(candidate,D,.18,rad+2)
          paper=paperInk(p,W,candidate,support)
          if(paper){Object.assign(r,candidate);break}
        }
      }
      if(paper){
        for(let i=0;i<paper.length;i++)if(paper[i]===1){
          const at=4*((r.y+Math.floor(i/r.w))*W+r.x+i%r.w)
          p.fill(255,at,at+3)
        }
        b.method='white';b.paper=true
        continue
      }
      if(b.cutouts)for(const c of b.cutouts){
        for(let y=Math.max(r.y,c.y);y<Math.min(r.y+r.h,c.y+c.h);y++){
          const start=(y-r.y)*r.w
          map.fill(0,start+Math.max(0,c.x-r.x),start+Math.min(r.w,c.x+c.w-r.x))
        }
      }
      if(b.extra)map=trimRepair(r,map,b,blocks)
      if(!map||!map.some(e=>e)){b.on=false;b.method='original';b.flags.push('No mask');continue;}
      if(b.extra&&!options.paintExtras&&!b.on){
        b.method='paint by hand'; b.fill='keep'; continue;
      }
      b.method='LaMa';b.outline=true;b.reverse=whiteness(p,W,r,false,isBlack)>.60;b.flags.push('Inspect background');patches.push({r,map,b});
    }
  }
  if(patches.length&&options.instant){
    diffuseInk(p,W,H,patches)
    for(const {b} of patches)b.method='diffusion'
  }else if(patches.length){
    try{
      // A neighbouring repair can extend into a balloon that has
      // already been cleared. Give verified flat fills the final say.
      const jobs=combinePatches(patches);
      // Use the same tile order for inference, serialization and replay.
      jobs.sort((a,b)=>Math.max(a.r.w,a.r.h)-Math.max(b.r.w,b.r.h));
      await neuralFill(page,vision,jobs,p,options);
    }
    catch(e){
      console.warn('LaMa failed. Original backgrounds kept for review. '+e.message.slice(0,150));
      for(const {b} of patches){b.on=false;b.fill='keep';b.method='original';b.flags.push('LaMa failed');}
    }
  }
  restoreFlat(p,W,flat,patches)
  for(const b of blocks){
    let box;
    if(['black','white'].includes(b.method) && Math.min(b.w,b.h)>13)box=safeBox(p,W,H,b,blocks,b.reverse?isBlack:isWhite);
    else box={x:b.x+b.w/2,y:b.y+b.h/2,w:b.w,h:b.h};
    if(b.method==='gradient')box={...box,w:b.h,h:b.w}
    b.box=box;
  }
  g.putImageData(im,0,0);
  return out;
}
// Combine nearby masks when both still fit the larger patch's original
// sampling window. Only copy predictions back through the union of masks.
export function combinePatches(patches){
 const out=[]
 for(const patch of patches){
   const b=patch.r
   const span=Math.max(b.w,b.h)
   let found=false
   for(const a of out){
     const x=Math.min(a.r.x,b.x),y=Math.min(a.r.y,b.y)
     const w=Math.max(a.r.x+a.r.w,b.x+b.w)-x,h=Math.max(a.r.y+a.r.h,b.y+b.h)-y
     const limit=Math.max(a.span,span)
     if(Math.min(a.span,span)<limit*.65||Math.max(w,h)>limit*1.35)continue
     const map=new Uint8Array(w*h)
     for(const {r,map:m} of [a,patch])for(let j=0;j<r.h;j++)for(let i=0;i<r.w;i++)if(m[j*r.w+i])map[(j+r.y-y)*w+i+r.x-x]=1
     Object.assign(a,{r:{x,y,w,h},map,span:limit});found=true;break
   }
   if(!found)out.push({...patch,span})
 }
 return out
}


export function restoreFlat(p,W,flat,patches){
 for(const {r,value} of flat)for(const {r:b,map} of patches){
   if(!overlap(b,r))continue
   const x1=Math.min(b.x+b.w,r.x+r.w),y1=Math.min(b.y+b.h,r.y+r.h)
   for(let y=Math.max(b.y,r.y);y<y1;y++)for(let x=Math.max(b.x,r.x);x<x1;x++){
     if(!map[(y-b.y)*b.w+x-b.x])continue
     const offset=(y*W+x)*4
     p[offset]=p[offset+1]=p[offset+2]=value
   }
 }
}

// Fill one ring of masked pixels at a time. Never sample other letters
// inside the same mask or write outside it. Preserve original alpha.
export function diffuseInk(p,W,H,patches){
 const mask=new Uint8Array(W*H)
 let count=0
 for(const {r,map} of patches)for(let y=0;y<r.h;y++){
   const offset=(r.y+y)*W+r.x
   for(let x=0;x<r.w;x++)if(map[y*r.w+x]&&!mask[offset+x]){
     mask[offset+x]=1;count++
   }
 }
 const queue=new Uint32Array(count)
 let tail=0
 const visit=i=>{if(mask[i]===1){mask[i]=2;queue[tail++]=i}}
 for(const {r,map} of patches)for(let y=0;y<r.h;y++){
   const offset=(r.y+y)*W+r.x
   for(let x=0;x<r.w;x++)if(map[y*r.w+x]){
     const i=offset+x
     if((x+r.x>0&&!mask[i-1])||(x+r.x<W-1&&!mask[i+1])||
        (i>=W&&!mask[i-W])||(i+W<mask.length&&!mask[i+W]))visit(i)
   }
 }
 let red,green,blue,n
 function sample(j){
   if(mask[j]){visit(j);return}
   red+=p[j*4];green+=p[j*4+1];blue+=p[j*4+2];n++
 }
 for(let start=0;start<tail;){
   const end=tail
   for(let k=start;k<end;k++){
     const i=queue[k],x=i%W
     red=green=blue=n=0
     if(x)sample(i-1)
     if(x+1<W)sample(i+1)
     if(i>=W)sample(i-W)
     if(i+W<mask.length)sample(i+W)
     p[i*4]=red/n;p[i*4+1]=green/n;p[i*4+2]=blue/n
   }
   while(start<end)mask[queue[start++]]=0
 }
 // Relax the seams where propagation fronts meet. Keep the rim fixed.
 for(let pass=0;pass<12;pass++)for(let k=0;k<tail;k++){
   const j=queue[pass%2?k:tail-1-k],x=j%W
   red=green=blue=n=0
   if(x)sample(j-1)
   if(x+1<W)sample(j+1)
   if(j>=W)sample(j-W)
   if(j+W<mask.length)sample(j+W)
   p[j*4]=red/n;p[j*4+1]=green/n;p[j*4+2]=blue/n
 }
}

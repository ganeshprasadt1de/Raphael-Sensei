// A full width gutter can separate rows even when the frame is tilted.
// Keep the original reading order within each row and preserve stable IDs.
export function panelRows(page,blocks){
 const lines=blocks.filter(b=>!b.extra)
 if(lines.length<2||lines.every((b,i)=>!i||lines[i-1].y<=b.y))return []
 const W=page.width,H=page.height
 const p=page.getContext('2d').getImageData(0,0,W,H).data
 const band=Math.max(2,Math.round(W*.003)), reach=band*6
 const samples=Array.from({length:48},(_,i)=>Math.floor(W*(.1+.8*i/47)))
 const byY=[...lines].sort((a,b)=>a.y+a.h/2-b.y-b.h/2)
 const cuts=[]
 for(let j=1;j<byY.length;j++){
  const top=byY.slice(0,j),bottom=byY.slice(j)
  if(Math.max(...top.map(b=>lines.indexOf(b)))<j)continue
  let found=false
  for(let n=0;n<=32&&!found;n++){
   const slope=(n%2?-1:1)*Math.ceil(n/2)*.01
   const edge=b=>slope*(b.x+b.w/2-W/2)
   const start=Math.max(reach+Math.abs(slope)*W/2,...top.map(b=>b.y+b.h-edge(b)))
   const end=Math.min(H-reach-1-Math.abs(slope)*W/2,...bottom.map(b=>b.y-edge(b)))
   for(let y=start+band;y<=end-band;y+=band){
    let above=0,below=0,miss=0
    for(const x of samples){
     const at=4*(Math.round(y+slope*(x-W/2))*W+x)
     if([0,-band,band].some(d=>p[at+d*4*W]<240)){if(++miss>1)break;continue}
     for(let k=band+1;k<=reach;k++)if(p[at-k*4*W]<95){above++;break}
     for(let k=band+1;k<=reach;k++)if(p[at+k*4*W]<95){below++;break}
    }
    if(miss<=1&&above>=31&&below>=31){found=true;cuts.push(j);break}
   }
  }
 }
 if(!cuts.length)return columnRows(lines,p,W,H,band)
 const order=b=>cuts.filter(k=>byY.indexOf(b)>=k).length
 return [...lines].sort((a,b)=>order(a)-order(b))
}

// A full height panel can share a page with a stack of shorter ones.
// Require a continuous ink divider, right to left groups and two black
// horizontal edges around a white gutter inside the shorter column.
function columnRows(lines,p,W,H,band){
 if(lines.length<3)return []
 for(let k=1;k<lines.length;k++){
   const right=lines.slice(0,k),left=lines.slice(k)
   const start=Math.max(Math.floor(.24*W),...left.map(b=>b.x+b.w))
   const end=Math.min(Math.floor(.76*W),...right.map(b=>b.x))
   if(start>=end)continue
   const inverted=group=>group.some((b,i)=>i&&group[i-1].y>b.y+b.h)
   if(!inverted(right)&&!inverted(left))continue
   for(let x=start;x<end;x++){
     let count=0
     for(let j=1;j<=32;j++){
       if(p[4*(Math.floor((.04+j*.92/33)*H)*W+x)]<95)count++
       if(j-count>1)break
     }
     if(count<31)continue
     const order=(group,lo,hi)=>{
       if(!inverted(group))return group
       const xs=Array.from({length:24},(_,i)=>Math.floor(lo+(hi-lo)*(.18+.64*i/23)))
       const solid=(y,dark)=>xs.every(a=>dark?p[4*(y*W+a)]<95:p[4*(y*W+a)]>=240)
       const min=Math.min(...group.map(b=>b.y+b.h)),max=Math.max(...group.map(b=>b.y))
       for(let y=min;y<max;y++){
         if(!solid(y,true))continue
         let bottom=y+1
         while(bottom<=y+band&&!solid(bottom,false))bottom++
         if(bottom>y+band)continue
         while(bottom<max&&bottom-y<band*24&&solid(bottom,false))bottom++
         if(bottom-y<band*3)continue
         const edge=bottom
         while(bottom<=edge+band&&!solid(bottom,true))bottom++
         if(bottom>edge+band)continue
         const above=group.filter(b=>b.y+b.h<=y),below=group.filter(b=>b.y>=bottom)
         if(above.length&&below.length&&above.length+below.length===group.length)return [...above,...below]
       }
       return group
     }
     const sorted=[...order(right,x,W),...order(left,0,x)]
     if(sorted.some((b,i)=>b!==lines[i]))return sorted
     break
   }
 }
 return []
}

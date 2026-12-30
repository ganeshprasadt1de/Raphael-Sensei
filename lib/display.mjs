import {createCanvas} from '@napi-rs/canvas'

function runs(hist,min,gap){
  const out=[]
  for(let i=0;i<hist.length;i++){
    if(hist[i]<min)continue
    const last=out.at(-1)
    if(last&&i-last[1]<=gap)last[1]=i+1
    else out.push([i,i+1])
  }
  return out
}

function ink(p,i){
  const r=p[i],g=p[i+1],b=p[i+2],hi=Math.max(r,g,b)
  const middle=r+g+b-hi-Math.min(r,g,b)
  return hi<23?1:middle<48&&hi-middle>21?2:0
}

export async function displayBands(page,vision,blocks){
  // Composite titles can produce tiny fragments in the effect detector.
  // Never replace a dialogue block or a legible independent caption.
  if(blocks.some(b=>!b.extra||b.approved||b.sourceEdited||b.ocrScore>=.85&&/[ぁ-龯]/u.test(b.jp)))return []
  const W=page.width,H=page.height
  if(H<W||H>W*2)return []
  const step=Math.max(1,Math.floor(W/400))
  const p=page.getContext('2d').getImageData(0,0,W,H).data
  const colored=[],dark=[]
  for(let y=0;y<H;y+=step)for(let x=0;x<W;x+=step){
    const type=ink(p,4*(x+y*W))
    if(type)(type===1?dark:colored).push(x-W/2,y-H/2)
  }
  const area=W*H/step**2
  if(colored.length<.06*area||colored.length>.56*area||dark.length<.01*area)return []
  const w=W/step,size=Math.ceil(H/step)*2
  // Straight strokes give the sharpest row and column projections at the
  // printing angle. Score both inks separately to retain their boundaries.
  let best=0,angle=0
  for(let a=-32;a<=32;a++){
    const cs=Math.cos(a*Math.PI/180)/step,sn=Math.sin(a*Math.PI/180)/step
    let score=0
    for(const list of [colored,dark]){
      const u=new Int32Array(size),v=new Int32Array(size)
      for(let i=0;i<list.length;i+=2){
        const x=list[i],y=list[i+1]
        u[Math.round(size/2+x*cs+y*sn)]++
        v[Math.round(size/2+y*cs-x*sn)]++
      }
      for(let i=2;i<size;i++)score+=(u[i]-u[i-2])**2+(v[i]-v[i-2])**2
    }
    if(score>best){best=score;angle=a}
  }
  const cs=Math.cos(angle*Math.PI/180),sn=Math.sin(angle*Math.PI/180)
  function project(list,axis,lo=0,hi=size){
    const bins=new Int32Array(size)
    for(let i=0;i<list.length;i+=2){
      const x=Math.round(size/2+(list[i]*cs+list[i+1]*sn)/step)
      const y=Math.round(size/2+(list[i+1]*cs-list[i]*sn)/step)
      const test=axis?x:y
      if(test>=lo&&test<hi)bins[axis?y:x]++
    }
    return bins
  }
  const cols=runs(project(colored,0),w*.05,w*.036)
  const bands=[]
  for(const [x,r] of cols.reverse()){
    if(r-x<.16*w||r-x>.48*w)continue
    const accents=runs(project(colored,1,x,r),w*.018,w*.04)
    const blacks=runs(project(dark,1,x,r),w*.018,w*.06)

    const large=accents.filter(([t,b])=>b-t>(r-x)*1.3&&b-t>.35*w)
    if(large.length!==1)continue
    const [top,bottom]=large[0]
    const adjacent=blacks.filter(([t,b])=>b-t>w*.24&&Math.min(Math.abs(t-bottom),Math.abs(b-top))<.12*w)
    if(adjacent.length!==1)continue
    const [t,b]=adjacent[0]
    const range=runs(project(dark,0,t,b),w*.021,w*.025).filter(([l,h])=>h-l>w*.08&&l>=x-.05*w&&h<=r+w*.05)
    if(range.length!==1)continue
    const [l,h]=range[0]
    bands.push(...[{l,h,t,b,type:1},{l:x,h:r,t:top,b:bottom,type:2}].sort((a,b)=>a.t-b.t))
  }
  if(bands.length<4||bands.length>8)return []
  // Keep the color transitions in vertical reading order. Pack the views
  // into one sheet so OCR can batch across words without stretching glyphs.
  const sheet=createCanvas(1024,256*bands.length),ctx=sheet.getContext('2d')
  ctx.fillStyle='white'
  ctx.fillRect(0,0,sheet.width,sheet.height)
  const q=[]
  for(const {l,h,t,b,type} of bands){
    const width=Math.round((h-l+w*.035)*step),height=Math.round((b-t+w*.035)*step)
    const m=createCanvas(width,height),g=m.getContext('2d'),d=g.createImageData(width,height)
    d.data.fill(255)
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const dx=x-width/2+(l+h-size)*step/2,dy=y-height/2+(t+b-size)*step/2
      const u=Math.round(dx*cs-dy*sn+W/2),v=Math.round(dx*sn+dy*cs+H/2)
      if(u<0||u>=W||v<0||v>=H)continue
      if(ink(p,4*(v*W+u))===type)d.data.fill(0,4*(x+y*width),4*(x+y*width)+3)
    }
    g.putImageData(d,0,0)
    const row=q.length/4
    for(const scale of [2,3,6,7]){
      const a=200/(1+scale*.36),bh=205-scale*5
      const x=q.length%4*256,y=row*256
      ctx.drawImage(m,x+128-a/2,y+128-bh/2,a,bh)
      q.push({x:x+10,y:y+10,w:236,h:236})
    }
  }
  await vision.ocr(sheet,q)
  const words=bands.map((_,i)=>agreedReading(q.slice(4*i,4*i+4).map(r=>[r.truncated?'':r.jp,r.ocrScore])))
  if(words.some(w=>!w))return []
  const jp=words.map(w=>w.jp).join('')
  if(!/[ぁ-ん]/u.test(jp)||!/[一-龯]/u.test(jp))return []
  const ocrScore=Math.min(...words.map(w=>w.score))
  return [{x:Math.round(.05*W),y:Math.round(.84*H),w:Math.round(.9*W),h:Math.round(.13*H),
    display:true,jp,ocrScore,confidence:ocrScore,extra:false}]
}

export function agreedReading(reads){
  const votes=new Map()
  for(const [text,score] of reads){
    const jp=text?.trim().replace(/[、。]+$/u,'')
    if(!/^[ぁ-んァ-ヺー一-龯々]{2,16}$/u.test(jp||''))continue
    const entry=votes.get(jp)||{jp,count:0,score:0}
    entry.count++
    entry.score=Math.max(entry.score,score)
    votes.set(jp,entry)
  }
  return [...votes.values()].find(v=>v.count>reads.length/2&&v.score>=.94)
}

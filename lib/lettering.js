(function(global){
'use strict';
const face={dialogue:'Letter',radio:'Letter',shout:'Letter',effect:'ImpactFX',caption:'Narration',small:'Arial'};
function design(b){
  const type=b.style;
  if(type==='effect'||type==='small'||b.lettering==='classic')
    return {family:face[type]||face.dialogue,width:1,step:type==='effect'?1.04:1.10,
      stroke:type==='shout' ? .076 : type==='radio' ? .045 : type==='dialogue' ? .043 : 0};
  return {family:'Narration',width:Math.min(.82,.71+b.box.w/1100),step:1.01,stroke:type==='shout' ? .045 : .019};
}
const upper=(b)=>b.caps===false||b.style==='small'?b.en:b.en.toUpperCase();
function fit(ctx,b,base){
  const limitW=Math.max(2,b.box.w*.97),limitH=Math.max(2,b.box.h*.98),type=b.style;
  // The English fonts lack Japanese corner quotes. Measure the same
  // punctuation we draw, keeping the original dialogue intact for editing.
  const raw=upper(b).trim().replace(/[「『]/g,'“').replace(/[」』]/g,'”');
  const texts=raw.split('\n').map(s=>s.trim()).filter(Boolean);
  if(!texts.length)return {rows:[],size:12,tooSmall:false};
  const preset=design(b),ratio=preset.step;
  const ceiling=type==='effect'?108:type==='small'?20:type==='shout'?43:type==='dialogue'?40:30;
  const cap=Math.max(12,Math.min(140,Math.round(ceiling*base)));
  ctx.font='100px '+preset.family;
  const widths=new Map();
  const measure=(s)=>{if(!widths.has(s))widths.set(s,ctx.measureText(s).width*preset.width/100);return widths.get(s)};
  // Pauses around a single reply can occupy their own rows. Keep both
  // marks attached when the full reply fits at the same size.
  const pauses=limitH>limitW&&raw.match(/^(…+|\.{3,})([\p{L}'’!?]+)(…+|\.{3,})$/u)?.slice(1);
  const groups=texts.map(s=>s.split(/\s+/).flatMap(word=>
    preset.width<1&&measure(word)*15*base>limitW ? word.split(/(?<=[A-Z]-)(?=[A-Z])/) : [word]));
  const join=(line,word)=>line+(line&&!line.endsWith('-')?' ':'')+word;
  function layout(sz){
    let out=[];
    const width=limitW/sz-(type==='radio'||(type==='shout'&&preset.width<1) ? .16 : .05);
    for(const group of groups){
      const n=group.length,cost=Array(n+1).fill(Infinity),next=[];cost[n]=0;
      for(let i=n-1;i>=0;i--){
        let line='';
        for(let j=i;j<n;j++){
          line=join(line,group[j]);
          const w=measure(line);if(w>width && (i!==j || w>width*1.3))break;
          const empty=(width-w)/width,orphan=line.length===1 ? .7 : 0;
          const breakCost=preset.width<1&&j<n-1&&/\s[A-Z]$/.test(line) ? .65 : 0;
          const v=cost[j+1]+breakCost+.5+empty*empty*((i===0||j===n-1) ? .67 : 1.1)+orphan;
          if(v<cost[i]){cost[i]=v;next[i]=j+1;}
        }
      }
      if(!Number.isFinite(cost[0]))return null;
      for(let i=0;i<n;i=next[i])out.push(group.slice(i,next[i]).reduce(join,''));
      if((out.length*ratio-.16)*sz>limitH)return null;
    }
    return out;
  }
  let lo=2,hi=cap,ok=null,size=2;
  while(lo<=hi){const s=(lo+hi)>>1,r=layout(s);if(r){size=s;ok=r;lo=s+1;}else hi=s-1;}
  if(pauses){
    const split=Math.floor(Math.min(cap,limitH/(3*ratio),limitW/(Math.max(...pauses.map(measure))+.16)));
    if(split>size){size=split;ok=pauses;}
  }
  const scale=Math.min(2.5,Math.max(.35,b.scale||1));size*=scale;
  return {rows:ok||texts,size,step:ratio*size,tooSmall:!ok||size<Math.max(9,12*base)};
}
function lettering(ctx,b,base){
  if(!b.on||!b.en?.trim())return;
  if(b.lobes?.length===2&&b.lobeFrame===JSON.stringify(b.box)&&b.lobes.map(p=>p.en).join(' ')===b.en.trim().replace(/\s+/g,' ')){
    const parts=b.lobes.map(part=>lettering(ctx,{...b,...part,lobes:null},base));
    return {size:Math.min(...parts.map(p=>p.size)),rows:parts.flatMap(p=>p.rows),tooSmall:parts.some(p=>p.tooSmall)};
  }
  ctx.save();
  const type=b.style,{rows,size,step,tooSmall}=fit(ctx,b,base);
  ctx.translate(b.box.x,b.box.y);ctx.rotate((b.angle||0)*Math.PI/180);
  
  const preset=design(b);
  ctx.font=size+'px '+preset.family;ctx.textBaseline='alphabetic';ctx.textAlign='center';ctx.lineJoin='round';
  const fg=b.reverse?'#fff':'#080808',bg=b.reverse?'#080808':'#fff';ctx.fillStyle=fg;
  const metrics=ctx.measureText('Hg');
  const dy=(metrics.actualBoundingBoxAscent-metrics.actualBoundingBoxDescent)/2+size*.065;
  const stroke=preset.stroke;
  let actualSize=size;
  rows.forEach((s,i)=>{
    const y=dy+(i-(rows.length-1)/2)*step;const maxWidth=b.box.w*(b.scale||1)/preset.width;
    const lineW=ctx.measureText(s).width;
    if(lineW>maxWidth)actualSize=Math.min(actualSize,size*maxWidth/lineW);
    ctx.save();if(type==='radio'||type==='shout')ctx.transform(1,0,-.14,1,.14*(y-size*.34),0);
    if(preset.width!==1)ctx.scale(preset.width,1);
    if(type==='effect'||b.outline||b.reverse){ctx.strokeStyle=bg;ctx.lineWidth=Math.max(1.7,size*(b.outline&&type==='dialogue' ? .24 : .16));ctx.strokeText(s,0,y,maxWidth);}
    if(stroke){ctx.strokeStyle=fg;ctx.lineWidth=size*stroke;ctx.strokeText(s,0,y,maxWidth);}
    ctx.fillText(s,0,y,maxWidth);ctx.restore();
  });
  ctx.restore();return {size,rows,tooSmall:tooSmall||actualSize<9};
}
function draw(ctx,original,clean,blocks,strokes=[]){
  const {width:W,height:H}=ctx.canvas;
  const base=Math.min(3,Math.max(.65,Math.min(W,H)/1150));
  ctx.drawImage(original,0,0);
  for(const b of blocks){
    if(!b.on||b.fill==='keep')continue;
    const r=b.erase;
    if(b.fill==='white'||b.fill==='black'){
      ctx.fillStyle=b.fill==='white'?'#fff':'#000';ctx.fillRect(r.x,r.y,r.w,r.h);
    }else ctx.drawImage(clean,r.x,r.y,r.w,r.h,r.x,r.y,r.w,r.h);
  }
  for(const s of strokes){
    if(!s.points?.length)continue;ctx.save();ctx.beginPath();
    for(let i=0;i<s.points.length;i++){
      const p=s.points[i],q=s.points[i-1]||p;
      const n=Math.max(1,Math.ceil(Math.hypot(q.x-p.x,q.y-p.y)/Math.max(1,s.radius*.5)));
      for(let j=1;j<=n;j++){const x=q.x+(p.x-q.x)*j/n,y=q.y+(p.y-q.y)*j/n;
        ctx.moveTo(x+s.radius,y);ctx.arc(x,y,s.radius,0,2*Math.PI);}
    }
    ctx.clip();if(s.mode==='restore'||s.mode==='clone')ctx.drawImage(original,s.dx||0,s.dy||0);
    else {ctx.fillStyle=s.mode==='ink'?'#000':'#fff';ctx.fillRect(0,0,W,H);}
    ctx.restore();
  }
  return blocks.map(b=>lettering(ctx,b,base));
}
global.MangaLetter={draw,fit,lettering};
})(globalThis);

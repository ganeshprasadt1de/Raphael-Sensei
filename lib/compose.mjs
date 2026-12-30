import {appName} from './app.mjs';
import {png} from './png.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createCanvas,GlobalFonts} from '@napi-rs/canvas';
import './lettering.js';
import {overlap} from './vision.mjs';

const root=path.resolve(import.meta.dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const families={Letter:'patrickhand_PatrickHand-Regular.ttf',ImpactFX:'bangers_Bangers-Regular.ttf',Narration:'comicneue_ComicNeue-Bold.ttf'};
let css='';
for(const [alias,f] of Object.entries(families)){
  const file=path.join(root,'fonts',f);
  if(!GlobalFonts.registerFromPath(file,alias))throw Error('Missing font '+f);
  css+="@font-face{font-family:"+alias+";src:url(data:font/ttf;base64,"+fs.readFileSync(file).toString('base64')+") format('truetype')}\n";
}
export const asData=canvas=>'data:image/png;base64,'+png(canvas).toString('base64');
const inline=x=>JSON.stringify(x).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
export function compose(page,clean,blocks,strokes=[]){
  const c=createCanvas(page.width,page.height),g=c.getContext('2d');
  const results=globalThis.MangaLetter.draw(g,page,clean,blocks,strokes);
  const seen=[];
  for(const [i,b] of blocks.entries()){
    if(!b.on||!results[i])continue;
    b.fontPx=+results[i].size.toFixed(1);
    if(results[i].tooSmall)b.flags.push('Small type');
    const a=(b.angle||0)*Math.PI/180,cs=Math.abs(Math.cos(a)),sn=Math.abs(Math.sin(a));
    const w=cs*b.box.w+sn*b.box.h,h=sn*b.box.w+cs*b.box.h;
    const r={x:b.box.x-w/2,y:b.box.y-h/2,w,h};
    if(r.x<0||r.y<0||r.x+r.w>c.width||r.y+r.h>c.height)b.flags.push('Edge');
    if(seen.some(a=>overlap(r,a)>.12*Math.min(a.w*a.h,r.w*r.h)))b.flags.push('Possible overlap');
    seen.push(r);
  }
  return c;
}
export function html(page,clean,project,images){
  const tmpl=read('lib/editor.html').replaceAll('/*APP_NAME*/',appName);
  const data={...project,orig:images?.[0]??asData(page),clean:images?.[1]??asData(clean)};
  return tmpl.replace('/*FONTS*/',()=>css).replace('/*RENDER*/',()=>read('lib/lettering.js')).replace('/*PROJECT*/',()=>inline(data));
}
export function updateLayout(blocks,fix,styles={}){
  for(const b of blocks){
    b.lettering=styles.lettering==='classic'?'classic':'manga';
    if(b.display){
      b.style='effect';b.reverse=true;b.outline=true;b.layout=true
      // Keep illustrated logos intact. Set one horizontal subtitle along
      // the lower edge instead of fitting the words into balloon lobes.
      if(b.catalogHeading)b.box={x:b.x+b.w/2,y:b.y+.86*b.h,w:b.w*.97,h:b.h*.27}
    }
    else if(b.extra&&b.on&&b.effectColumn&&!b.corrected){
      // The inpainting margin includes surrounding art. Letter only the column.
      const {x,y,w,h}=b.effectColumn
      b.style='effect';b.angle=90;b.box={x:x+w/2,y:y+h/2,w:h*.82,h:w};b.layout=true
    }else if(b.extra&&b.on&&b.inkBox&&!b.corrected){
      const q=b.inkBox
      b.style='effect';b.reverse=false;b.layout=true;b.angle=q.h>q.w*1.65?90:-12
      const vertical=b.angle===90
      // A slanted outline extends past the nominal width. Keep room
      // for its white stroke along the sides of tall sound effects.
      const narrow=!vertical&&q.h>q.w&&b.en.length<=8
      if(narrow)b.angle=-21
      if(!vertical&&q.w>1.05*q.h&&q.h>b.h*1.6){
        b.box={x:q.x+q.w*.5,y:q.y+q.h*.32,w:q.w*.85,h:q.h*.42}
      }else b.box={x:q.x+q.w/2,y:q.y+q.h/2,w:vertical?q.h*.92:q.w*(narrow ? .86 : .96),h:vertical?q.w*.85:q.h*.67}
    }else if(b.sound&&!b.corrected){
      b.style='effect';b.layout=true;b.outline=true;
      if(b.h>1.5*b.w&&b.en.length>=4){
        b.angle=90;b.box={x:b.x+b.w/2,y:b.y+b.h/2,w:b.h,h:b.w};
      }
    }
    else if(b.caption&&!b.corrected&&b.h>=3*b.w&&b.en?.length>=6){
      b.angle=0;b.style='dialogue';b.layout=true;b.outline=true
      const x=b.captionCenter??(b.x+b.w/2)
      b.box={x,y:b.y+b.h/2,w:Math.min(b.w*1.35,2*x-8),h:b.h*.9}
    }
    else if(!b.extra&&b.reverse&&b.box.h>b.box.w*4&&b.en?.length>=6){b.angle=90;b.style='effect';b.box={...b.box,w:b.box.h*.9,h:b.box.w*.8};}
    else if(!b.extra&&/[!！]/u.test(b.jp)&&/[?？]/u.test(b.jp))b.style='shout';
    if(b.jp?.length>5 && b.jp.startsWith('…'))b.style='radio';
    if(!b.extra&&b.jp?.length>10&&b.ocrScore>.7&&b.jp.match(/^(?:―|…|\.\.\.)/))b.style='radio';
    if(!b.extra&&styles.shout===false&&b.style==='shout')b.style='dialogue';
    const f=fix?.find(q=>q.index===b.index&&Math.abs(q.x-b.x)<=8&&Math.abs(q.y-b.y)<=8);
    if(!f)continue;
    if(f.layout){
      if(f.lobeFrame===JSON.stringify(f.box)&&Array.isArray(f.lobes)&&f.lobes.length===2&&
        f.lobes.every(part=>typeof part?.en==='string'&&part.box&&['x','y','w','h'].every(k=>Number.isFinite(part.box[k])))){
        b.lobes=f.lobes;b.lobeFrame=f.lobeFrame;
      }
      if(['classic','manga'].includes(f.lettering))b.lettering=f.lettering;
      if(f.box&&['x','y','w','h'].every(k=>Number.isFinite(f.box[k])&&Math.abs(f.box[k])<50000))b.box=f.box;
      if(f.style&&['effect','dialogue','radio','shout','small','caption'].includes(f.style))b.style=f.style;
      if(Number.isFinite(f.angle))b.angle=f.angle;
      if(Number.isFinite(f.scale))b.scale=f.scale;
      b.layout=true;b.outline=!!f.outline;b.reverse=!!f.reverse;b.caps=f.caps;
      if(['auto','keep','white','black'].includes(f.fill))b.fill=f.fill;
      if(f.on===false)b.on=false;
    }
  }
}

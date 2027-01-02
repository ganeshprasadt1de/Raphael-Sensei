import {reliableLine} from './reader-context.mjs'
import {roman} from './roman.mjs'
import fs from 'node:fs';
import {supportsPageFormat} from './app.mjs';
import path from 'node:path';
export const norm=s=>String(s||'').normalize('NFKC').replace(/[―—…\.・\s]+/g,'').trim();
const text=(x,n=500)=>typeof x==='string'?x.slice(0,n).trim():'';
function pairs(obj){
  return Object.fromEntries(Object.entries(obj||{}).filter(([a,b])=>a&&typeof b==='string'&&b.trim()).map(([a,b])=>[a.slice(0,200),b.trim().slice(0,600)]));
}
export function readJSON(file,dflt={}){
  if(!fs.existsSync(file))return dflt;
  try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}
  catch{throw Error('Invalid JSON in '+file+'. Check quotes and commas.');}
}
export function writeJSON(file,val){
  const tmp=file+'.partial-'+process.pid;
  fs.writeFileSync(tmp,JSON.stringify(val,null,2)+'\n');fs.renameSync(tmp,file);
}
export function validBook(id){
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(id)&&!/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id);
}
function grams(s){
  const set=new Set();
  for(const [w] of String(s).matchAll(/[一-龯々ァ-ヴーぁ-ん]{2,}/g)){
    for(let i=0;i<w.length-1;i++){
      const g=w.slice(i,i+2);if(!/^[ぁ-ん]+$/.test(g))set.add(g);
    }
  }
  return set;
}
export function suggestions(pages,known) {
  const count=new Map();
  for(const page of pages)for(const l of page.lines){
    const hits=new Set([...l.jp.matchAll(/[ァ-ヶ][ァ-ヶー・]{1,14}|[一-龯]{1,4}(?=さん|くん|君|ちゃん|様|先輩|先生)/g)].map(v=>v[0]));
    for(const word of hits)if(!Object.hasOwn(known,word))count.set(word,(count.get(word)||0)+1);
  }
  return [...count.entries()].filter(x=>x[1]>=2).sort((a,b)=>b[1]-a[1]).slice(0,120).map(([term,uses])=>({term,uses}));
}
export class Story{
  constructor(folder,book,opts={}){
    if(!validBook(book))throw Error('Use an English book ID with letters, digits, _ or -. Start with a letter or digit.');
    this.book=book;this.where=path.join(folder,book);fs.mkdirSync(this.where,{recursive:true});
    this.conf=path.join(this.where,'series.json');
    if(!fs.existsSync(this.conf))writeJSON(this.conf,{title:book,notes:'',glossary:{},approved:{},soundEffects:{}});
    for(const sub of ['input','output','corrections'])fs.mkdirSync(path.join(this.where,sub),{recursive:true});
    this.record=path.join(this.where,'history.json');this.save=opts.save!==false;this.reader=opts.reader;
    const record=readJSON(this.record,{pages:[]});this.pages=record.pages;this.excluded=new Set(record.excluded||[]);this.boundary=opts.fresh?this.pages.length:0;
    this.runPages=[];this.refresh();
  }
  isolate(ids){
    // Retain completion IDs but keep unrelated dialogue and portraits separate.
    for(const id of ids)this.excluded.add(id)
    this.pages=this.pages.filter(p=>!this.excluded.has(p.id))
    this.runPages=this.runPages.filter(p=>!this.excluded.has(p.id))
    const chapter=Object.create(this)
    Object.assign(chapter,{pages:[],runPages:[],save:false,names:{},notes:'',glossary:{},terms:new Map(),fx:{}})
    return chapter
  }
  persist(){
    writeJSON(this.record,{book:this.book,pages:this.pages,...this.excluded.size&&{excluded:[...this.excluded]}})
    if(!this.reader)writeJSON(path.join(this.where,'suggestions.json'),suggestions(this.pages,this.glossary))
  }
  refresh(){
    const c=readJSON(this.conf);
    this.title=c.title;
    this.names=pairs(readJSON(path.join(this.where,'cast.json')).names);
    this.notes=text(c.notes,850);this.glossary=pairs(c.glossary);
    this.terms=new Map(Object.entries(pairs(c.approved)).map(([a,b])=>[norm(a),b]));
    this.fx=pairs(c.soundEffects);this.reviews=new Map();this.edits=new Map();
    const dir=path.join(this.where,'corrections');
    const files=fs.readdirSync(dir).filter(f=>f.endsWith('.corrections.json')).sort((a,b)=>fs.statSync(path.join(dir,a)).mtimeMs-fs.statSync(path.join(dir,b)).mtimeMs);
    for(const file of files){
      const data=readJSON(path.join(dir,file));
      if(data.book!==this.book||!supportsPageFormat(data.format)||!Array.isArray(data.blocks)||!/^[a-f0-9]{64}$/.test(data.id))continue;
      this.reviews.set(data.id,data.blocks);this.edits.set(data.id,data);
    }
    for(const data of this.edits.values()){
      if(this.excluded.has(data.id))continue
      for(const b of data.blocks)if(b.remember&&b.en&&b.jp&&norm(b.jp))this.terms.set(norm(text(b.jp)),text(b.en));
      for(const [k,v] of Object.entries(pairs(data.addTerms)))if(!Object.hasOwn(this.glossary,k))Object.defineProperty(this.glossary,k,{value:v,enumerable:true,configurable:true});
    }
    for(const entry of this.boundary?this.runPages:this.pages){
      if(this.edits.has(entry.id))continue
      for(const line of entry.lines||[])this.learnReading(line)
    }
  }
  learnReading(b){
    if(!b.nameReadings||b.sourceEdited||b.corrected||b.approved)return
    const entries=Object.entries(pairs(b.nameReadings))
    const call=entries.length===1&&b.ruby&&roman(b.ruby)===entries[0][1]&&
      b.jp?.match(/^([一-龯]{2,4})(?:くん|君|ちゃん|さん|様|殿|先輩)[!！?？.…]*$/u)?.[1]===entries[0][0]
    if((!call&&entries.length!==2)||entries.some(([k,v])=>!(b.jp?.startsWith(k)||b.ruby&&b.jp?.includes('は'+k))||
      this.glossary[k]&&this.glossary[k]!==v||this.names[k]&&this.names[k]!==v))return
    for(const [k,v] of entries)if(!Object.hasOwn(this.glossary,k))this.glossary[k]=v
  }
  fixes(id,blocks){
    const fix=this.reviews.get(id);
    for(let i=0;i<blocks.length;i++){
      const b=blocks[i],f=fix?.find(q=>q.index===i&&Math.abs(q.x-b.x)<=8&&Math.abs(q.y-b.y)<=8);
      if(f&&text(f.jp)&&f.jp!==b.jp){
        b.rawOCR=b.jp;b.jp=text(f.jp);b.sourceEdited=true;
      }
      if(f&&Number.isFinite(f.order))b.order=f.order;
      b.index=i;b.order??=i;
      if(f?.speaker)b.speaker=text(f.speaker,70);
      if(f?.corrected&&text(f.en)){b.approved=text(f.en);b.remember=!!f.remember;}
      else if(this.terms.has(norm(b.jp)) && norm(b.jp))b.approved=this.terms.get(norm(b.jp));
    }
  }
  // Apply new reviews when retrieving a page, even before its next render.
  dialogue(page){
    const edits=this.reviews.get(page.id);
    if(!edits)return page.lines;
    const byIndex=new Map(edits.filter(v=>!v.extra).map(v=>[v.index,v]));
    const result=[];
    for(const line of page.lines){
      const f=byIndex.get(line.index);
      if(!f){result.push(line);continue;}
      byIndex.delete(line.index);
      if(f.on===false&&f.layout)continue;
      result.push({...line,jp:text(f.jp)||line.jp,en:(f.corrected?text(f.en):'')||line.en,
        localText:f.corrected||f.jp&&f.jp!==line.jp?undefined:line.localText,
        speaker:typeof f.speaker==='string'?text(f.speaker,70):line.speaker,order:f.order,corrected:f.corrected});
    }
    for(const f of byIndex.values()){
      if(f.on&&f.corrected&&text(f.en)&&text(f.jp))result.push(f);
    }
    return result.sort((a,b)=>(a.order??a.index)-(b.order??b.index));
  }
  // A past passive and a potential can have the same spelling. Match the
  // preceding action and the repeated verb in an earlier conditional.
  // Search before truncating recent dialogue. Keep the matched pair together.
  eventReferences(id,blocks){
    const refs={}
    const clear=b=>b?.jp&&b.ocrScore>=.95&&!b.extra&&!b.sourceEdited&&!b.corrected&&!b.approved&&!b.truncated&&!b.catalogHeading
    let earlier
    for(let i=1;i<blocks.length;i++){
      const a=blocks[i-1],b=blocks[i]
      if(!clear(a)||!clear(b)||a.speaker&&b.speaker&&a.speaker!==b.speaker)continue
      const end=b.jp.match(/([一-龯][ぁ-ん]+)られた[。!！.…]*$/u)?.[1]
      const start=a.jp.match(/([一-龯][ぁ-ん]+)た[。!！.…]*$/u)?.[1]
      if(!start||!end||start===end)continue
      if(!earlier){
        const index=this.pages.findIndex(p=>p.id===id)
        const before=this.boundary?this.runPages:index<0?this.pages:this.pages.slice(0,index)
        earlier=before.slice(-4).flatMap(p=>this.dialogue(p))
      }
      const matches=new Set()
      for(const entry of earlier){
        const line=entry.jp
        if(!line||line.length>80||!line.endsWith(end+'る'))continue
        const pos=line.indexOf(start+'ると')
        if(pos<1)continue
        const noun=line.slice(0,pos).match(/^([一-龯ァ-ヶー]+)を?$/u)?.[1]
        const en=text(entry.corrected?entry.en:entry.localText??entry.en)
        if(noun&&a.jp.includes(noun))matches.add(en?line+' → '+en:line)
      }
      if(matches.size===1&&Number.isInteger(b.index))refs[b.index]=[...matches][0]
    }
    return refs
  }
  history(id,blocks) {
    const idx=this.pages.findIndex(p=>p.id===id);
    const before=this.boundary?this.runPages:(idx<0?this.pages:this.pages.slice(0,idx));
    const format=b=>{
      const jp=text(b.jp), en=(b.corrected?text(b.en):'')||this.terms.get(norm(jp))||text(b.localText??b.en);
      const label=text(b.speaker,70)
      const person=/^(?:character|girl|boy|man|woman|male|female) [0-9]+$/i.test(label)&&!b.corrected?'':label
      return [person,jp,en].filter(Boolean).join(' → ');
    };
    // Standalone reactions after a pause contain no name or subject.
    // Keep them in the page record without displacing recent dialogue.
    const relevant=b=>!b.afterPause||b.corrected||!/^([ぁ-んァ-ン])([!?！？.…]+)$/.test(b.jp)
    const recent=before.slice(-4).flatMap(p=>this.dialogue(p).filter(relevant).map(format)).slice(-10);
    const source=blocks.filter(b=>!b.extra).map(b=>b.jp).join(' ');
    const query=grams(source);
    // After silent panels a dropped particle removes the shared bigram.
    // Only count independent earlier subjects, never a substring of a name.
    const subjects=new Map();
    if(!recent.length)for(const [,key] of source.matchAll(/(?:^|[\s、。.…!?！？])([一-龯])(?=[一-龯][ぁ-ん]{2})/gu))
      subjects.set(key,new Map());
    const matches=[];
    for(const p of before.slice(0,Math.max(0,before.length-4))){
      for(const b of this.dialogue(p)){
        if(!relevant(b))continue
        const g=grams(b.jp);let hit=0;for(const word of g)if(query.has(word))hit++;
        if(hit>=2)matches.push({value:format(b),weight:hit/Math.sqrt(g.size+1)});
        if(subjects.size)for(const [,key] of b.jp.matchAll(/(?<![一-龯々])([一-龯])(?=[はが])/gu))
          subjects.get(key)?.set(b.jp,b);
      }
    }
    for(const lines of subjects.values())if(lines.size>=2)
      for(const b of [...lines.values()].slice(-3))matches.push({value:format(b),weight:0});
    matches.sort((a,b)=>b.weight-a.weight);
    return [...new Set([...matches.slice(0,3).map(b=>b.value),...recent])];
  }
  commit(id,blocks,label='',scene,chapter,catalog){
    const lines=blocks.filter(b=>b.on&&!b.extra&&!b.catalogCredit&&!b.catalogHeading&&!b.catalogTitle&&b.creditParent==null&&b.en).map(b=>{
      const {jp,en,localText,speaker,index,speakerId,addressee,nameReadings,spelling,afterPause}=b
      const nameEvidence=!b.sourceEdited&&!b.corrected&&/[\u30a1-\u30f6][\u30a1-\u30f6\u30fc]{2,}/.test(jp)&&reliableLine(b)
      return {jp,en,...nameEvidence&&{nameEvidence},...afterPause&&{afterPause},...localText&&{localText},
        speaker,index,...spelling&&{spelling},
        ...nameReadings&&!b.sourceEdited&&!b.corrected&&!b.approved&&{nameReadings,...b.ruby&&{ruby:b.ruby}},
        ...speakerId&&{speakerId},...addressee&&{addressee}}
    })
    const entry={id,label,lines,scene,chapter,...catalog&&{catalog}};
    const old=this.pages.findIndex(p=>p.id===id);
    if(old<0)this.pages.push(entry);else this.pages[old]=entry;
    this.runPages.push(entry);
    if(this.save){this.excluded.delete(id);this.persist()}
  }
}

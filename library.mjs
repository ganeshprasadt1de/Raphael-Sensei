import './lib/offline.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createInterface} from 'node:readline/promises';
import {spawnSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {Story,readJSON,writeJSON,validBook} from './lib/story.mjs';
import {shelf} from './lib/shelf.mjs';
import {exportChapters} from './lib/strips.mjs';
import {archiveOut} from './lib/archive.mjs';
import {MODELS} from './lib/translator.mjs';
const root=import.meta.dirname,books=path.join(root,'books');
fs.mkdirSync(books,{recursive:true});
const term=createInterface({input:process.stdin,output:process.stdout});
const ask=async q=>(await term.question(q)).trim();
const openFolder=dir=>{
  console.log(dir);
  if(process.platform==='win32'){const ps=spawn('explorer.exe',[dir],{detached:true,stdio:'ignore'});ps.unref();}
};
import {appName} from './lib/app.mjs';
const heading='\n'+appName+'   /   Japanese to English';
const getSeries=()=>fs.readdirSync(books,{withFileTypes:true}).filter(e=>e.isDirectory()&&validBook(e.name)&&fs.existsSync(path.join(books,e.name,'series.json'))&&e.name!=='benchmark').map(e=>e.name).sort();
function start(args){
  term.pause();
  const result=spawnSync(process.execPath,[path.join(root,'main.mjs'),...args],{cwd:root,stdio:'inherit'});
  term.resume();
  if(result.status!==0)console.log('Run could not finish. Check the message above.');
  return result.status===0;
}
async function memory(s){
  const data=readJSON(s.conf);
  console.log('\nSeries notes:',s.notes||'(empty)');
  console.log('Known terms:',s.glossary);
  const guesses=readJSON(path.join(s.where,'suggestions.json'),[]);
  console.log('Repeated terms worth checking:',guesses.slice(0,20).map(t=>t.term+' ('+t.uses+')').join(', ')||'none');
  console.log('1  Add a name or term     2  Replace notes     3  Add an exact line\n4  Add a sound effect     5  Open the series folder     Enter to return');
  const op=await ask('Memory > ');
  if(op==='5')return openFolder(s.where);
  if(op==='2'){
    const notes=await ask('Characters, pronouns or relationships (one line, up to 850 characters) > ');
    if(notes)data.notes=notes.slice(0,850);else return;
  }else if(['1','3','4'].includes(op)){
    const jp=await ask('Japanese > ');if(!jp)return;
    const en=await ask('Approved English > ');if(!en)return;
    const key={'1':'glossary','3':'approved','4':'soundEffects'}[op];
    data[key]={...data[key],[jp]:en};
  }else return;
  writeJSON(s.conf,data);console.log('Saved for this series.');
}
async function manage(id) {
  let profile=readJSON(path.join(root,'settings.json')).profile;
  const dir=path.join(books,id),folders=shelf(dir),{input,output}=folders;
  while(true){
    const s=new Story(books,id),cfg=readJSON(s.conf);
    console.log('\n'+(cfg.title||id)+'  /  '+profile+'  /  '+s.pages.length+' remembered pages');
    console.log('1  Open input folder      2  Translate new pages    3  Open results');
    console.log('4  Watch input folder     5  Series memory          6  Switch mode');
    console.log('7  Reprocess all          8  Join screenshots       9  Export CBZ');
    console.log('C  Automatic summaries and relationships (may contain mistakes)');
    console.log('B  Back to library        Q  Quit');
    const k=(await ask('Choose > ')).toLowerCase();
    try{
      if(k==='q')return false;
      if(k==='b')return true;
      if(k==='1'){openFolder(input);continue;}
      if(k==='3'){await exportChapters(folders);openFolder(output);continue;}
      if(k==='5'){await memory(s);continue;}
      if(k==='c'){
        const context=readJSON(path.join(dir,'context.json'),{chapters:[],relationships:[]});
        for(const c of context.chapters)console.log(c.chapter,c.summary);
        for(const p of context.portraits||[])console.log(p.name,'matched on',new Set(p.observations.map(o=>o.id)).size,'page(s).')
        for(const r of context.relationships)console.log('Suggested interaction',r.a,r.relation,r.b,'('+r.pages.length+' pages)');
        continue;
      }
      if(k==='6'){
        const other=profile==='fast'?'quality':'fast';
        if(fs.existsSync(path.join(root,'models',MODELS[other])))profile=other;
        else console.log('Run 01_Setup.cmd and choose both modes to add '+other+'.');
        continue;
      }
      if(k==='9'){console.log('Wrote',archiveOut(path.join(dir,'output'),id,profile));continue;}
      if(!['2','4','7','8'].includes(k))continue;
      const params=['--book',id,'--profile',profile];
      if(k==='8'){
        const joinDir=path.join(dir,'join');fs.mkdirSync(joinDir,{recursive:true});openFolder(joinDir);
        console.log('Only put parts of ONE page in join, numbered from top to bottom.');
        if((await ask('Press Enter to join or B to cancel > ')).toLowerCase()==='b')continue;
        params.push('--join',joinDir);
      }else{
        if(k==='4')params.push('--watch','--new-only');
        if(k==='2')params.push('--new-only');
        if(k==='7'){
          console.log('This regenerates matching exports. Keep edits with Save corrections or Save editable copy first.');
          if((await ask('Reprocess all input pages? Y to continue > ')).toLowerCase()!=='y')continue;
          params.push('--fresh');
        }
      }
      if(start(params))openFolder(output);
    }catch(e){console.error(e.message);}
  }
}
try{
  let run=true;
  while(run){
    const ids=getSeries();console.log(heading+'\n');
    ids.forEach((id,i)=>console.log(' '+(i+1)+'   '+(readJSON(path.join(books,id,'series.json')).title||id)+'   ['+id+']'));
    console.log('\n N   New series     Q   Quit');
    const cmd=(await ask('Library > ')).toLowerCase();
    if(cmd==='q')break;
    let id=ids[Number(cmd)-1];
    if(cmd==='n'){
      const title=await ask('Series title > ');if(!title)continue;
      const slug=title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,42);
      id=(slug||'series')+'-'+createHash('sha256').update(title).digest('hex').slice(0,7);
      const s=new Story(books,id);writeJSON(s.conf,{...readJSON(s.conf),title});
      openFolder(shelf(s.where).input);
    }
    if(id)run=await manage(id);
  }
}catch(e){console.error(e.message);process.exitCode=1;}finally{term.close();}

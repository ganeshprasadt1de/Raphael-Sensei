import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {createCanvas} from '@napi-rs/canvas';
import AdmZip from 'adm-zip';
import {Story,readJSON,writeJSON,validBook} from '../lib/story.mjs';
import {readingOrder,split,makePage} from '../lib/vision.mjs';
import {parseResult,Translator} from '../lib/translator.mjs';
import {compose,html} from '../lib/compose.mjs';
import {normalizeNames} from '../lib/checks.mjs';
import {archiveOut,importChapters} from '../lib/archive.mjs';
import {clean} from '../lib/cleanup.mjs';
const a='a'.repeat(64),b='b'.repeat(64);
const line=(jp='花子',en='Hanako')=>({jp,en,x:20,y:10,w:55,h:100,index:0,on:true,extra:false,flags:[],method:'white',erase:{x:20,y:10,w:55,h:100},style:'dialogue',box:{x:51,y:60,w:85,h:110},angle:0,scale:1,confidence:.95,ocrScore:.99});
function temp(t){const folder=fs.mkdtempSync(path.join(os.tmpdir(),'manga-test-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));return folder}
test('Series files persist across restarts without sharing corrections, history or vocabulary',t=>{
 const dir=temp(t),s=new Story(dir,'book-A');s.commit(a,[line()]);s.commit(b,[line('次','Next')]);
 const edit={format:'MangaLocal-1',book:'book-A',id:a,blocks:[{...line('花子','Hana'),corrected:true,remember:true,speaker:'Mia'}],addTerms:{花子:'Hana'}};
 for(const k of ['book-A','book-B']){const d=new Story(dir,k);writeJSON(path.join(d.where,'corrections','1.corrections.json'),edit);}
 const s1=new Story(dir,'book-A'),s2=new Story(dir,'book-B'),r=line(),q=line();s1.fixes('later',[r]);s2.fixes('later',[q]);
 assert.equal(r.approved,'Hana');assert.equal(q.approved,undefined);
 assert.ok(s1.history(b,[])[0].includes('Mia'));assert.ok(s1.history(b,[])[0].includes('Hana'));assert.equal(s2.history(b,[]).length,0);
 assert.equal(s1.glossary['花子'],'Hana');assert.equal(s2.glossary['花子'],undefined);assert.deepEqual(s1.history(a,[]),[]);
 assert.deepEqual(new Story(dir,'book-A',{fresh:true}).history('new',[]),[]);
});
test('Longer story retrieves relevant older dialogue and preserves explicit terms',t=>{
 const dir=temp(t);const s=new Story(dir,'m1');s.commit(a,[line('国際通信網','network')]);
 for(let i=0;i<8;i++)s.commit(String(i),[line('ボタン','button')]);
 assert.ok(s.history(b,[line('古い通信網です')]).some(l=>l.includes('network')));
 assert.ok(readJSON(path.join(s.where,'suggestions.json')).find(t=>t.term==='ボタン'));
});
test('Reading order uses the panel gap before splitting linked balloons',()=>{
 const r=[{x:10,y:15,w:60,h:140},{x:120,y:20,w:17,h:140},{x:22,y:190,w:88,h:35},{x:144,y:181,w:55,h:32}];
 assert.deepEqual(readingOrder(r),[r[1],r[0],r[3],r[2]]);
 const seg=new Float32Array(1024**2);for(let y of [0,80])for(let i=0;i<38;i++)for(let j=0;j<20;j++)seg[(y+i)*1024+j]=1;
 assert.equal(split({x:0,y:0,w:20,h:119},seg).length,2);
});
test('Page context, previous speaker and lookahead reach the local inference prompt',async()=>{
 const tr=new Translator('',{profile:'fast'});const requests=[];
 tr.ask=async u=>{requests.push(u);return '["Over here!","What?"]'};
 let lines=[line('ここだ'),line('何')];lines[0].speaker='Mia';
 await tr.translate(lines,{},true,{notes:'two friends',history:['Previous exchange'],next:['何だろう']});
 assert.equal(requests.length,1);for(const t of ['two friends','Mia','Previous exchange','何だろう','ここだ','何'])assert.ok(requests[0].includes(t));
 assert.equal(lines[1].en,'What?');assert.equal(parseResult('["a"]',2),null);assert.equal(parseResult('[{}]',1),null);
});
test('Malformed group output does not shift dialogue into other bubbles',async()=>{
 const tr=new Translator('');let n=0;
 tr.ask=async()=>['["one"]','["1"]','["2"]'][n++];const lines=[line('ここ'),line('ここです')];await tr.translate(lines);
 assert.deepEqual(lines.map(l=>l.en),['1','2']);
});
test('Honorifics and explicit overrides',async()=>{
 const r=line('マーハちゃん','Hi Maha-chan!');normalizeNames([r],{マーハ:'Maha'});assert.equal(r.en,'Hi Maha!');
 const v=line();v.approved='Vera';const tr=new Translator('');tr.ask=()=>assert.fail('Locked line was sent for inference');await tr.translate([v]);assert.equal(v.en,'Vera');
});
test('Workbook IDs cannot traverse folders',()=>{for(const bad of ['..','../evil','C:','/mnt','CON','ABC/../BAD'])assert.equal(validBook(bad),false)});
test('The review page embeds inert data, and inactive masks leave pixels alone',async()=>{
 const bg=createCanvas(180,240),g=bg.getContext('2d');g.fillStyle='white';g.fillRect(0,0,180,240);g.fillStyle='black';g.fillRect(100,50,5,50);g.fillRect(37,34,11,45);
 const r=line('花子','</script><img src=x>');
 const cleanPage=await clean(bg,{blocks:[r],s:1,seg:new Float32Array(1024**2),ox:0,oy:0},null,{});
 assert.equal(r.method,'white');assert.equal(cleanPage.getContext('2d').getImageData(101,65,1,1).data[0],0);
 r.on=false;assert.deepEqual(compose(bg,cleanPage,[r]).toBuffer('image/png'),bg.toBuffer('image/png'));
 const data=html(bg,cleanPage,{blocks:[r]});assert.ok(!data.includes('</script><img src=x>'));assert.ok(data.includes("connect-src 'none'"));
});
test('Offline archive import sorts pages, ignores nonimages and can be repeated',async t=>{
 const dir=temp(t);const z=new AdmZip();for(const n of [10,2])z.addFile('ch1/'+n+'.png',createCanvas(80,n+40).toBuffer('image/png'));z.addFile('note.txt',Buffer.from('ignore'));
 z.writeZip(path.join(dir,'A.cbz'));assert.equal(importChapters(dir),2);assert.equal(importChapters(dir),0);
 const d=path.join(dir,fs.readdirSync(dir).find(b=>!b.includes('.')));const pages=fs.readdirSync(d).filter(p=>p.endsWith('.png')).sort().map(p=>path.join(d,p));
 assert.equal((await makePage([pages[0]])).height,42);assert.equal((await makePage(pages)).height,92);
 fs.copyFileSync(pages[0],path.join(dir,'01-fast.png'));const out=archiveOut(dir,'A','fast');assert.equal(new AdmZip(out).getEntries().length,1);
});
test('Online transports are disabled at runtime',async()=>{
 await import('../lib/offline.mjs');const n=await import('node:net');
 assert.throws(()=>globalThis.fetch('data:text/plain,test'),/disabled/);
 assert.throws(()=>n.createServer().listen(0),/disabled/);
});
test('A saved correction can reorder, hide or add a line in future context before rendering again',t=>{
 const dir=temp(t),s=new Story(dir,'book-C');
 const source=['一','二','三'].map((jp,index)=>({...line(jp,['one','two','three'][index]),index,order:index}));
 s.commit(a,source);
 const blocks=[{...source[0],order:1.5},{...source[1]},{...source[2],layout:true,on:false},
  {...line('四','four'),index:1004,order:1.25,manual:true,corrected:true,on:true}];
 writeJSON(path.join(s.where,'corrections','test.corrections.json'),{format:'MangaLocal-1',book:'book-C',id:a,blocks});
 s.refresh();
 const detected=source.map(v=>({...v}));s.fixes(a,detected);
 assert.equal(detected[0].order,1.5);
 assert.deepEqual(s.history(b,[]),['二 → two','四 → four','一 → one']);
});
test('A corrected Japanese reading can be translated even if the OCR was uncertain',async t=>{
 const s=new Story(temp(t),'japanese');
 const blocks=[{...line('電話',''),corrected:false}];
 writeJSON(path.join(s.where,'corrections','j.corrections.json'),{format:'MangaLocal-1',book:'japanese',id:a,blocks});
 s.refresh();
 const r={...line('電活',''),ocrScore:.32,truncated:true};s.fixes(a,[r]);
 const tx=new Translator('');tx.ask=async u=>{assert.ok(u.includes('電話'));return '["Phone"]'};
 await tx.translate([r]);assert.equal(r.en,'Phone');assert.equal(r.rawOCR,'電活');assert.ok(r.on);
});
test('a repeated subject can survive silent panels without matching unrelated compounds',t=>{
 const s=new Story(temp(t),'subject')
 s.commit('1',[line('猫はどこだ','Where is the cat?')])
 s.commit('2',[line('猫がいる','There is a cat')])
 s.commit('3',[line('犬はどこだ','Where is the dog?')])
 for(let i=4;i<10;i++)s.commit(String(i),[])
 assert.equal(s.history('next',[line('猫帰ってきた')]).length,2)
 assert.deepEqual(s.history('next',[line('犬帰ってきた')]),[])
 assert.deepEqual(s.history('next',[line('子猫帰ってきた')]),[])
 assert.deepEqual(s.history('next',[line('猫舌')]),[])
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {matchSeries,catalogTerms,startSearch,conflictingCover} from '../lib/catalog.mjs'
import {Story} from '../lib/story.mjs'

const q='North Star'
const node={name:{native:'セリーナ・ウッド',full:'Serena Wood',first:'Serena',last:'Wood'}}
const manga={id:123,title:{native:'北の星',english:q},characters:{nodes:[node]}}
const data=matchSeries(q,[manga])
test('long reader slugs may lose final punctuation but must identify one complete title',()=>{
 const title='Adventures Beyond The Mountains'
 const item={id:10,title:{romaji:title+'!'}}
 assert.equal(matchSeries(title,[item])?.id,10)
 assert.equal(matchSeries(title,[item,{id:20,title:{english:title}}]),null)
 assert.equal(matchSeries(title+'?',[item]),null)
 assert.equal(matchSeries(title,[{id:20,title:{english:title+' II!'}}]),null)
})
const line=(fields={})=>({index:2,on:true,jp:'セリーナ様です',en:'Lady Serina is here.',ocrScore:.99,...fields})
test('require one exact series and an unambiguous native spelling',()=>{
 assert.equal(matchSeries(q,[manga,{...manga,id:456}]),null)
 for(const other of ['North Star 2','North Star+','North Star!','Star'])assert.equal(matchSeries(other,[manga]),null)
 assert.equal(matchSeries('north-star',[manga]).names['セリーナ'],'Serena')
 const other={name:{...node.name,last:'West',full:'Serena West',native:'セリーナ・ウェスト'}}
 const result=matchSeries(q,[{...manga,characters:{nodes:[node,other]}}])
 assert.equal(result.names['セリーナ'],undefined)
})
test('protect edits, ambiguity, longer names, uncertain reads and unsupported text',()=>{
 for(const patch of [{extra:true},{jp:'セリーナズ'},{ocrScore:.89},{approved:true},{corrected:true},{literal:true},{sourceEdited:true},{truncated:true},{en:'Serina and Serena'},{en:'A different girl.'},{on:false}]){
   const b=line(patch),before={...b}
   assert.deepEqual(catalogTerms(data,[b]),{})
   assert.deepEqual(b,before)
 }
 assert.deepEqual(catalogTerms(data,[line()],{'セリーナ':'Sirena'}),{})
 assert.deepEqual(catalogTerms(data,[line()],{},[{index:2}]),{})
})
test('only change supported names and standalone titles',()=>{
 const b=line(),title=line({jp:'北の星',en:'Star in the north',speaker:'anon'}),other=line({jp:'北の星が見える'})
 assert.deepEqual(catalogTerms(data,[b,title,other]),{'セリーナ':'Serena'})
 assert.equal(b.en,'Lady Serena is here.')
 assert.equal(title.en,q)
 assert.equal(title.speaker,undefined)
 assert.deepEqual(other,line({jp:'北の星が見える'}))
})
test('catalog spelling stays out of generation history and manual corrections take priority',()=>{
 const s=Object.assign(Object.create(Story.prototype),{pages:[],reviews:new Map(),terms:new Map(),runPages:[],save:false})
 const b=line()
 catalogTerms(data,[b])
 s.commit('a',[b])
 assert.match(s.history('b',[])[0],/Serina/)
 assert.match(s.pages[0].lines[0].en,/Serena/)
 s.reviews.set('a',[{index:2,corrected:true,en:'Custom'}])
 assert.match(s.history('b',[])[0],/Custom/)
})
test('opt out ignores cached entries and malformed queries never start a worker',t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'search-'))
 t.after(()=>fs.rmSync(folder,{recursive:true}))
 fs.mkdirSync(path.join(folder,'.cache'))
 const file=path.join(folder,'.cache','series-search.json')
 for(const [entry,status] of [[{match:data},'cached'],[{match:null},'unmatched'],[{failed:true},'unavailable']]){
   fs.writeFileSync(file,JSON.stringify({title:q,version:5,time:Date.now(),...entry}))
   assert.equal(startSearch(folder,q,true).status,status)
   assert.deepEqual(startSearch(folder,q,false),{status:'off'})
 }
 assert.equal(startSearch(folder,'../private',true).status,'off')
})
test('a long title without its subtitle needs a unique result',()=>{
 const title='A Long Journey Beyond the Sky'
 const extended={...manga,title:{romaji:title+': Another story'}}
 assert.equal(matchSeries(title,[extended]).id,123)
 assert.equal(matchSeries(title,[extended,manga]),null)
 assert.equal(matchSeries(q,[{...manga,title:{english:q+': The Sequel'}}]),null)
})
test('preserve a separate illustrated number and restore the same edit regions',async()=>{
 const {creditRows,restoreCredits}=await import('../lib/catalog.mjs')
 const credits={'Original Story':['北山','Kitayama'],Art:['小町','Komachi'],'Character Design':['サクラ','Sakura']}
 const original={jp:'原作北山漫画小町キャラクター原案サクラ第八話夜空',x:0,y:0,w:200,h:100}
 const pixels=new Uint8ClampedArray(200*100*4).fill(255)
 for(let y=0;y<100;y++)for(let x=0;x<200;x++){
   if(y<18||y>=30&&y<50||y>=62&&(x<64||x>=82))pixels[(y*200+x)*4]=0
 }
 const page={getContext:()=>({getImageData:()=>({data:pixels})})}
 const vision={ocr:async(p,[a,b])=>{
    Object.assign(a,{jp:'キャラクター原案サクラ',ocrScore:1})
    Object.assign(b,{jp:'夜空',ocrScore:1})
 }}
 const blocks=[{...original}]
 await creditRows(page,blocks,vision,{credits,id:3},['小町'])
 assert.deepEqual(blocks,[original])
 await creditRows(page,blocks,vision,{credits,id:3},[])
 assert.equal(blocks.length,2)
 assert.equal(blocks[0].h,50)
 assert.equal(blocks[1].x,82)
 assert.match(blocks[0].literal,/Komachi/)
 const saved=blocks.map((b,index)=>({...b,index}))
 const restored=[{...original}]
 restoreCredits(restored,saved)
 assert.equal(restored.length,2)
 assert.equal(restored[1].jp,'夜空')
 assert.equal(restored[0].h,50)
 const invalid=[{...original}]
 restoreCredits(invalid,[saved[0],{...saved[1],x:220}])
 assert.deepEqual(invalid,[original])
})
test('titles and credits do not become conversation history',()=>{
 const s=Object.assign(Object.create(Story.prototype),{pages:[],reviews:new Map(),terms:new Map(),runPages:[],save:false})
 const b=line({jp:'北の星',en:'Star in the north'})
 catalogTerms(data,[b])
 s.commit('a',[b,line({catalogCredit:'Book artist'}),line({creditParent:0}),line()])
 assert.equal(s.history('b',[]).length,1)
 assert.match(s.history('b',[])[0],/Serina/)
})

test('aliases have equal weight and never break a tie',()=>{
 const candidate={...manga,synonyms:['A Different Name','Alt: Full Title']}
 assert.equal(matchSeries('a-different name',[candidate]).id,manga.id)
 assert.equal(matchSeries('A Different Name',[candidate,{...candidate,id:456}]),null)
 assert.equal(matchSeries('A Different Name',[candidate,{id:5,title:{english:'A Different Name'}}]),null)
 assert.equal(matchSeries('A Different',[candidate]),null)
})
test('a confirmed older match remains reusable',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oldAni-'))
 t.after(()=>fs.rmSync(dir,{recursive:true}))
 fs.mkdirSync(path.join(dir,'.cache'))
 fs.writeFileSync(path.join(dir,'.cache','series-search.json'),JSON.stringify({title:q,version:3,time:1,match:data}))
 assert.deepEqual(startSearch(dir,q,true).match,data)
})

test('a mixed title needs matching ends and evidence for the translated words',()=>{
 const t={id:42,title:{native:'空の勇者の話',romaji:'Yuusha no Sora no Majikkugeeto wo Koete Sekai o Sukuu',english:'Magic Gate in the Sky'}}
 const query='Yuusha no Sora no Magic Gate o Koete Sekai wo Sukuu'
 assert.equal(matchSeries(query,[t]).id,42)
 assert.equal(matchSeries(query.replace('Gate','King'),[t]),null)
 assert.equal(matchSeries(query,[t,{...t,id:3}]),null)
})
test('short romanizations require consistent titles and respect corrections',()=>{
 const match={id:4,names:{'リード':'Leed'}}
 for(const [jp,en,expected] of [['リード様','Lord Reed','Lord Leed'],['リード','Lord Reed','Lord Reed'],['リード様','A Reed','A Reed']]){
  const b=line({jp,en})
  catalogTerms(match,[b])
  assert.equal(b.en,expected)
 }
})
test('contradictory credits need independent title evidence',()=>{
 const match={label:['海の向こうの魔法使い'],credits:{'Original Story':['山田太郎'],'Art':['川本']}}
 const title={jp:'星のかなたの勇者の大冒険',y:12,ocrScore:.9}
 const credits={jp:'原作佐藤、作画大井',y:900,ocrScore:.95}
 assert.ok(conflictingCover(match,[title,credits],1000))
 for(const rows of [[credits],[title,{...credits,ocrScore:.5}],[title,{...credits,jp:'原作山田太郎、作画大井'}],[{...title,jp:match.label[0]},credits]])assert.equal(conflictingCover(match,rows,1000),false)
})
test('unrelated chapters keep completion IDs only',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'context-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const s=new Story(root,'abc')
 const lines=[line({en:'Someone called.'})]
 s.commit('a',lines)
 s.commit('b',lines)
 const other=s.isolate(['b'])
 assert.deepEqual(other.history('b',lines),[])
 other.commit('b',[line({en:'Unrelated'})])
 s.persist()
 const restored=new Story(root,'abc')
 assert.deepEqual(restored.pages.map(p=>p.id),['a'])
 assert.ok(restored.excluded.has('b'))
 assert.ok(!JSON.stringify(restored.history('c',lines)).includes('Unrelated'))
})

test('require prior chapter evidence for shortened names and protect compounds',()=>{
 const match={id:1,names:{'セリナス':'Serinus','カルル':'Karuru'}}
 const seen=new Map()
 const spell=(en,jp='セリナス')=>{
   const b=line({jp,en})
   catalogTerms(match,[b],{},[],[],seen)
   return b.en
 }
 assert.equal(spell('Serina-sama'),'Serina-sama')
 spell('Serinus')
 assert.equal(spell('Serina-sama'),'Serinus-sama')
 assert.equal(spell('Serina-like'),'Serina-like')
 assert.equal(spell('Serina and Serinus'),'Serina and Serinus')
 spell('Karuru','カルル')
 assert.equal(spell('Karlu','カルル'),'Karuru')
 seen.clear()
 assert.equal(spell('Karlu','カルル'),'Karlu')
})

test('a confirmed vowel pair in a draft establishes the spelling for later lines',()=>{
 const match={id:1,names:{'セリナス':'Serinous'}},seen=new Map()
 for(const en of ['Serinus','Serina-sama']){
   const b=line({jp:'セリナス様',en})
   catalogTerms(match,[b],{},[],[],seen)
   assert.equal(b.en,en.includes('-')?'Serinous-sama':'Serinous')
 }
})

test('subtitle punctuation respects the same mixed title evidence and ambiguity checks',()=>{
 const t={id:39,title:{native:'空の勇者の話',romaji:'Yuusha no Sora no Majikkugeeto wo Koete Sekai o Sukuu',english:'Magic Gate in the Sky'}}
 for(const separator of [': ', '：',' ~ ']){
   const q='Yuusha no Sora no'+separator+'Magic Gate o Koete Sekai wo Sukuu'
   assert.equal(matchSeries(q,[t])?.id,39)
   assert.equal(matchSeries(q.replace('Magic','Golden'),[t]),null)
   assert.equal(matchSeries(q,[t,{...t,id:78}]),null)
 }
})

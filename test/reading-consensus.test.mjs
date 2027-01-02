import {test} from 'node:test'
import assert from 'node:assert/strict'
import {joinReadings,consensus,classifyColumns,staggeredColumns} from '../lib/reading-consensus.mjs'
import {introductionReading,givenReadings} from '../lib/surnames.mjs'
import {horizontalCaption} from '../lib/reading-consensus.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {dialoguePunctuation,japanese,Translator} from '../lib/translator.mjs'
test('numbered subtitles retain their own text and adjacent dialogue in one call',async()=>{
 const tx=new Translator('',{instant:true,profile:'fast'})
 const blocks=['第4話「海の向こう」','おはよう','第5章『Luna』'].map(jp=>({jp,w:300,h:32,ocrScore:.98}))
 let calls=0
 tx.ask=async(prompt,limit,count)=>{
   calls++
   assert.equal(count,5)
   assert.match(prompt,/海の向こう/)
   return JSON.stringify(['Episode 4','Across the sea','Morning!','Chapter 5','Moon'])
 }
 await tx.translate(blocks)
 assert.equal(calls,1)
 assert.deepEqual(blocks.map(b=>b.en),['Episode 4 · Across the sea','Morning!','Chapter 5 · Luna'])
})
test('long given names respect the series dictionary and kanji boundaries',()=>{
 assert.deepEqual(givenReadings('ねえ龍之介見てよ！'),['龍之介 = Ryuunosuke'])
 assert.deepEqual(givenReadings('ねえ龍之介見てよ！',{龍之介:'Ryu'}),[])
 assert.deepEqual(givenReadings('東龍之介'),[])
 assert.deepEqual(givenReadings('健太郎さん'),['健太郎 = Kentarou'])
})
test('horizontal captions need contrasting ink and a reliable clause',()=>{
 const page=createCanvas(600,800),g=page.getContext('2d')
 const b={x:100,y:100,w:220,h:20,extra:true,ocrScore:.96}
 g.fillStyle='white';g.fillRect(0,0,600,800)
 assert.equal(horizontalCaption(page,b),false)
 g.fillStyle='black'
 for(let x=100;x<320;x+=10)g.fillRect(x,100,4,20)
 assert.equal(horizontalCaption(page,b),true)
 const items=['新しい道が開きました。','ガタガタガタガタ！','新しい道が開きました。','新しい道が開きました。']
   .map((jp,i)=>({...b,horizontalCaption:true,jp,truncated:i===2,ocrScore:i===3?.6:.96}))
 classifyColumns(items)
 assert.deepEqual(items.map(b=>b.extra),[false,true,true,true])
})
test('vertical calls require an uncertain glyph, dictionary evidence and agreement on the full line',async()=>{
 for(const variant of ['agree','conflict','unknown','wrong position','approved','known','truncated']){
   const jp=variant==='known'?'大国ーー！':'夫国ーー！'
   const word=variant==='unknown'?'玉国':'大国'
   const b={jp,x:60,y:40,w:32,h:160,ocrScore:.84,approved:variant==='approved',
     ocrAlternatives:variant==='wrong position'?[['夫','国','園']]:[['','夫','天']]}
   await consensus({width:480,height:640},[b],{ocr:async(_,q)=>{
     assert(!['approved','known'].includes(variant))
     assert.equal(q.length,3)
     q.forEach((v,i)=>Object.assign(v,{ocrScore:.95,truncated:variant==='truncated'&&i===1,
       jp:i===0?word+'ーー！':i===2&&variant==='conflict'?'小国':word}))
   }},{consensus:4})
   assert.equal(b.jp,variant==='agree'?'大国ーー！':jp)
 }
})
test('English pauses do not suppress a whole bubble or conceal untranslated text',()=>{
 assert.equal(dialoguePunctuation('Waitーーー what?'),'Wait… what?')
 assert.equal(dialoguePunctuation('IーーI see'),'I… I see')
 assert(japanese(dialoguePunctuation('Waitーーーカレー')))
 assert(japanese(dialoguePunctuation('カレー')))
})
test('only identify unambiguous personal introductions outside the glossary',()=>{
 assert.equal(introductionReading('田中太郎１６歳'),'田中太郎 = Tarou Tanaka')
 assert.equal(introductionReading('田中太郎16歳',{太郎:'Taro'}),undefined)
 assert.equal(introductionReading('田中太郎'),undefined)
 assert.equal(introductionReading('東京駅16歳'),undefined)
})
test('independent column reads must confirm a valid conjugated verb',async()=>{
 for(const [a,b,expected] of [['道をはしって','道をはしって','道をはしって'],['道をはしって','道をはぞって','道をはぞって'],['道をはぜって','道をはぜって','道をはぞって']]){
   const end='目的地に着いた'
   const block={x:45,y:40,w:50,h:175,jp:'道をはぞって'+end,ocrScore:.967}
   await consensus({width:480,height:480},[block],{ocr:async(_,q)=>{
     assert.equal(q.length,2)
     Object.assign(q[0],read(a))
     Object.assign(q[1],read(b))
   }})
   assert.equal(block.jp,expected+end)
 }
})
const read=jp=>({jp,ocrScore:.99})
test('compact captions require both margins and a decoder alternative',async()=>{
 for(const [a,b,accept] of [['夜明前','夜明前',true],['夜明前','夜明後',false],['夜明後','夜明後',false]]){
   const block={jp:'夜朋前',ocrScore:.89,ocrAlternatives:[['夜','朋','明']],x:40,y:40,w:64,h:71}
   const approved={...block,approved:true}
   await consensus({width:200,height:200},[block,approved],{ocr:async(_,q)=>{
     assert.equal(q.length,2)
     assert.notEqual(q[0].w,q[1].w)
     Object.assign(q[0],read(a))
     Object.assign(q[1],read(b))
   }},{consensus:3})
   assert.equal(block.jp,accept?'夜明前':'夜朋前')
   assert.equal(approved.jp,'夜朋前')
 }
})
test('overlap must be informative, unique and complete',()=>{
 const a=read('街を出てから長い旅が始まった')
 const b=read('長い旅が始まったそして春になった')
 assert.equal(joinReadings(a,b),'街を出てから長い旅が始まったそして春になった')
 assert.equal(joinReadings(a,{...b,truncated:true}),undefined)
 assert.equal(joinReadings(a,{...b,ocrScore:.7}),undefined)
 assert.equal(joinReadings(a,read('長い旅が始まった長い旅が始まった')),undefined)
})
test('voicing requires agreement on every crop and protects manual text',async()=>{
 const b={x:100,y:80,w:50,h:150,jp:'学校へ行ぎたい',ocrScore:.94}
 const edit={...b,approved:true}
 const page={width:500,height:500}
 for(const agree of [false,true]){
   await consensus(page,[b,edit],{ocr:async(_,q)=>{
     assert.equal(q.length,3)
     q.forEach((v,i)=>Object.assign(v,read(i||agree?'学校へ行きたい':'学校へ行く')))
   }})
   assert.equal(b.jp,agree?'学校へ行きたい':edit.jp)
   assert.equal(edit.jp,'学校へ行ぎたい')
 }
})
test('residual dialogue needs alignment with one nearby text region',()=>{
 const b={...read('本当に行くの'),extra:true,x:100,y:100,w:26,h:140}
 const a={...read('どうして行くの'),x:136,y:50,w:84,h:190}
 for(const others of [[],[a,a],[{...a,y:20}],[a]]){
   const item={...b}
   classifyColumns([item,...others])
   assert.equal(item.extra,!(others.length===1&&others[0]===a))
 }
})
test('staggered ink bands trim independently and straight columns retain their full heights',()=>{
 const seg=new Float32Array(1024*1024)
 const blocks=[{x:160,y:30,w:80,h:400},{x:80,y:30,w:80,h:400}]
 const band=(x,y,n)=>{for(let j=y;j<y+n;j++)seg.fill(1,1024*j+x,1024*j+x+52)}
 band(170,30,220)
 band(90,210,220)
 const d={blocks,seg,s:1,ox:0,oy:0}
 const changes=staggeredColumns(d)
 assert.equal(changes.length,2)
 assert.ok(changes[0][1].h<230)
 assert.ok(changes[1][1].y>=200)
 const caption={...read('子供の笑顔を守りたい'),x:5,y:360,w:59,h:122,extra:true}
 classifyColumns([caption,...changes.map(([,r])=>r)])
 assert.equal(caption.extra,false)
 band(90,30,180)
 assert.deepEqual(staggeredColumns(d),[])
})

test('offset text requires the original prefix and agreement across crop sizes',async()=>{
 const seg=new Uint8Array(1024*320)
 for(let y=10;y<290;y++){
   if(y<176)seg.fill(1,y*1024+118,y*1024+204)
   if(y>=148)seg.fill(1,y*1024+12,y*1024+104)
 }
 const a='この道を通って駅まで行きましょう',b='それから本を買います'
 for(const agree of [true,false]){
   const jp=a+b.slice(0,5)+'あいう'
   const block={x:10,y:10,w:200,h:280,jp,ocrScore:.9}
   await consensus({width:320,height:320},[block],{ocr:async(_,crops)=>{
     crops.forEach((v,i)=>Object.assign(v,read(i<3?a:i===5&&!agree?'そうですね':b)))
   }},{s:1,ox:0,oy:0,seg})
   assert.equal(block.jp,agree?a+b:jp)
 }
})

test('a vertical clause survives residual segmentation while effects and incomplete fragments remain separate',()=>{
 const samples=['◆街に戻る旅人たち…','ゴゴゴゴゴ','★この物語はフ','さわさわさわ…','一人で帰る友人たち']
 const blocks=samples.map((jp,i)=>({jp,w:60,h:380,extra:true,ocrScore:i===4?.68:.93}))
 classifyColumns(blocks)
 assert.deepEqual(blocks.map(b=>b.extra),[false,true,true,true,true])
})

test('heading boundaries need matching crops and preserve conflicting readings',async()=>{
 const title='星の世界で始まる冒険物語'
 for(const agree of [false,true]){
   const b={x:20,y:10,w:400,h:100,jp:title+'>隣',ocrScore:.8}
   await consensus({width:480,height:320},[b],{ocr:async(_,q)=>{
     assert.equal(new Set(q.map(r=>r.h)).size,3)
     q.forEach((v,i)=>Object.assign(v,read(i||agree?title:title+'続')))
   }})
   assert.equal(b.jp,agree?title:title+'>隣')
   assert.equal(b.h,agree?78:100)
 }
})
test('decorated caption requires a marker and agreement on the entire clause',async()=>{
 for(const agree of [false,true]){
   const b={extra:true,x:80,y:50,w:45,h:240,jp:'『遠い世界に旅立つ。',ocrScore:.77}
   await consensus({width:480,height:320},[b],{ocr:async(_,q)=>{
     q.forEach((v,i)=>Object.assign(v,read(i===2?'◆遠い世界に旅立つ。':i||agree?b.jp:'『遠い国に旅立つ。')))
   }})
   classifyColumns([b])
   assert.equal(b.extra,!agree)
 }
})

test('a numbered badge stays outside a verified title and disagreement preserves the source',async()=>{
 for(const agree of [true,false]){
   const b={x:100,y:100,w:230,h:28,jp:'#2*旅立ちの朝日',ocrScore:.73}
   await consensus({width:600,height:500},[b],{ocr:async(_,q)=>{
     assert.equal(q.length,4)
     q.forEach((v,i)=>Object.assign(v,read(i||agree?'旅立ちの朝に':'旅立ちの朝だ')))
   }})
   assert.equal(b.jp,agree?'旅立ちの朝に':'#2*旅立ちの朝日')
   assert.equal(b.x>100,agree)
 }
})
test('Instant keeps compact printed headings eligible for the second OCR check',()=>{
 const page=createCanvas(1000,1400),g=page.getContext('2d')
 const b={x:100,y:100,w:300,h:75,extra:true}
 g.fillStyle='white';g.fillRect(0,0,page.width,page.height)
 assert.equal(horizontalCaption(page,b),false)
 g.fillStyle='black'
 for(let x=100;x<400;x+=50)g.fillRect(x,115,16,45)
 assert.equal(horizontalCaption(page,b),true)
 assert.equal(horizontalCaption(page,{...b,w:120}),false)
 assert.equal(horizontalCaption(page,{...b,h:20,w:80}),false)
})

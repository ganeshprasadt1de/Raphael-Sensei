import test from 'node:test'
import assert from 'node:assert/strict'
import {mangaReading,alignReadings,joinComplements} from '../lib/lexicon.mjs'
import {normalizeSurnames} from '../lib/surnames.mjs'
import {Translator} from '../lib/translator.mjs'
import {numberedPrompt} from '../lib/review.mjs'

test('a Japanese pause does not invalidate a complete English answer or hide other lines',async()=>{
 for(const opts of [{instant:true,profile:'fast'},{profile:'fast'},{profile:'quality'}]){
  const tx=new Translator('.',opts),calls=[]
  tx.ask=async prompt=>{calls.push(prompt);return '["ー…Listen.","Use Limit Break!"]'}
  const blocks=['ー...聞いて','【限界突破】を使え！'].map(jp=>({jp,ocrScore:1,confidence:1}))
  await tx.translate(blocks)
  assert.equal(calls.length,1)
  assert.match(calls[0],/【限界突破】/)
  assert.equal(blocks[0].en,'…Listen.')
  assert.ok(blocks.every(b=>b.on))
  assert.equal(blocks[1].jp,'【限界突破】を使え！')
  assert.match(numberedPrompt(blocks,{glossary:{}}),/Limit Break/)
 }
})
test('preserve protected names, uncertain OCR and unrelated words',()=>{
 const line={jp:'タカハシさん',en:'Takahashii!',on:true,ocrScore:1}
 const blocks=[{...line},{...line,approved:true},{...line,corrected:true},{...line,ocrScore:.6},{...line,en:'There is nothing here.'}]
 normalizeSurnames(blocks)
 assert.deepEqual(blocks.map(b=>b.en),['Takahashi!',line.en,line.en,line.en,'There is nothing here.'])
 const copy={...line}
 normalizeSurnames([copy],{タカハシ:'Takahashii'})
 assert.equal(copy.en,line.en)
 normalizeSurnames([copy],{},{タカハシ:'Takahashii'})
 assert.equal(copy.en,line.en)
})
test('OCR alternatives need independent evidence and must respect corrections',()=>{
 const candidate=()=>({jp:'【険聖】',ocrAlternatives:[['【','険','剣']],ocrScore:.9})
 const history=['【剣聖】の力 → Sword Saint']
 const a=candidate()
 alignReadings([a])
 assert.equal(a.jp,'【険聖】')
 alignReadings([a],history)
 assert.equal(a.jp,'【剣聖】')
 assert.equal(a.rawOCR,'【険聖】')
 const untouched=[{...candidate(),approved:true},{...candidate(),sourceEdited:true},{...candidate(),ocrAlternatives:[]}]
 alignReadings(untouched,history)
 assert.ok(untouched.every(b=>b.jp==='【険聖】'))
})

test('isolated kana require matching OCR, noun position and context',()=>{
 const make=()=>({jp:'自分の「カ」',ocrAlternatives:[['自分の「','カ','力']]})
 const b=make()
 alignReadings([b])
 assert.equal(b.jp,'自分の「カ」')
 const other={jp:'「カ」',ocrAlternatives:[['「','カ','力']]}
 alignReadings([b,other],['力を貸せ → Help me'])
 assert.equal(b.jp,'自分の「力」')
 assert.equal(other.jp,'「カ」')
})

test('a shouted surname needs two distinct matching bilingual lines',()=>{
 const b={jp:'ハ嶋ッ!!',en:'Ha-shima!!',on:true,ocrScore:.96}
 const a={jp:'八嶋さん',en:'Yashima!'},other={jp:'八嶋です',en:"I'm Yashima."}
 normalizeSurnames([b],{},{},[a,a])
 assert.equal(b.en,'Ha-shima!!')
 normalizeSurnames([b],{},{八嶋:'Other'},[a,other])
 assert.equal(b.en,'Ha-shima!!')
 normalizeSurnames([b],{},{},[a,other])
 assert.equal(b.en,'Yashima!!')
})

test('split dictionary names only at a unique boundary and protect common nouns',()=>{
 assert.equal(mangaReading('ヤマダタロウです'),'Yamada Taroです')
 assert.equal(mangaReading('タカハシナオキは元気だ'),'Takahashi Naokiは元気だ')
 assert.equal(mangaReading('ボードゲームは好きか'),'ボードゲームは好きか')
 assert.equal(mangaReading('仲間の技能'),'仲間の技能')
 assert.equal(mangaReading('ヤマダタロウです',{ヤマダ:'Yamada'}),'ヤマダタロウです')
})

test('join only contiguous split columns with a complementary imperative',()=>{
 const pair=()=>['英雄に','なれ！'].map((jp,i)=>({jp,x:60-20*i,y:42,w:20,h:110,confidence:1,ocrScore:1}))
 const intact=pair()
 intact[1].y+=10
 joinComplements(intact)
 assert.equal(intact.length,2)
 const split=pair()
 joinComplements(split)
 assert.equal(split.length,1)
 assert.equal(split[0].jp,'英雄になれ！')
 assert.equal(split[0].w,40)
 assert.equal(split[0].x,40)
})

import {panelRows} from '../lib/panels.mjs'
import {createCanvas} from '@napi-rs/canvas'
test('a panel beside stacked rows preserves reading order within each column',()=>{
 const c=createCanvas(640,860),g=c.getContext('2d')
 const blocks=[[500,60],[260,450],[90,90]].map(([x,y])=>({x,y,w:30,h:160}))
 g.fillStyle='white';g.fillRect(0,0,640,860)
 g.fillStyle='black';g.fillRect(0,310,320,4);g.fillRect(0,336,320,4)
 assert.deepEqual(panelRows(c,blocks),[])
 g.fillRect(320,0,4,860)
 assert.deepEqual(panelRows(c,blocks),[blocks[0],blocks[2],blocks[1]])
})

import {pageOCR} from '../lib/headings.mjs'
test('read a chapter number and title in one batch and reject conflicting digits',async()=>{
 const page=createCanvas(640,960),ctx=page.getContext('2d')
 ctx.fillStyle='black'
 ctx.fillRect(0,0,page.width,page.height)
 ctx.fillStyle='white'
 for(const [x,w] of [[1,10],[14,12],[28,12],[44,12],[68,23],[94,22]])ctx.fillRect(x,1,w,22)
 for(const digits of ['12','17']){
   const b={x:0,y:0,w:120,h:24},calls=[]
   await pageOCR(page,[b],{ocr:async(_,batch)=>{
     calls.push(batch.length)
     batch.forEach((v,i)=>Object.assign(v,{jp:['ぉ12m再会',digits,'再会','第12話再会'][i],ocrScore:.96}))
   }})
   assert.deepEqual(calls,[4])
   assert.equal(b.jp,digits==='12'?'第12話再会':'ぉ12m再会')
 }
})

import {matchHeading,creditRows} from '../lib/catalog.mjs'
test('a chapter heading only restores a unique supported title segment',()=>{
 const manga={native:'僕の天空冒険物語～次の旅～'}
 const heading={jp:'第9話再会',ocrScore:.9}
 const logo={jp:'天空冒険坊々',ocrScore:.68,w:380,h:90}
 const other={...logo,jp:'天空の冒険だ'}
 const b={...logo}
 matchHeading([b],manga,800)
 assert.equal(b.jp,logo.jp)
 matchHeading([heading,b,other],manga,800)
 assert.equal(other.jp,'天空の冒険だ')
 assert.equal(b.jp,'天空冒険物語')
 assert.equal(b.rawOCR,logo.jp)
})

test('two bylines need both names and cannot consume adjacent dialogue',async()=>{
 const match={id:25,credits:{Story:['田中太郎','Taro Tanaka'],Art:['森明子','Akiko Mori']}}
 const p='原作田中太郎......漫画森'
 const block={jp:p+'朋子',ocrAlternatives:[[p,'朋','明']],ocrScore:.8,w:160,h:60}
 const rows=[block,{...block,ocrAlternatives:[]},{...block,jp:p+'明子ですか'},{...block,sourceEdited:true}]
 await creditRows(null,rows,null,match,[])
 assert.equal(block.literal,'Story: Taro Tanaka\nArt: Akiko Mori')
 assert.ok(rows.slice(1).every(b=>!b.literal))
 const reserved={...block,literal:null}
 await creditRows(null,[reserved],null,match,['森明子'])
 assert.equal(reserved.literal,null)
})

test('logo captions retain artwork and stay outside dialogue context',async()=>{
 const {updateLayout}=await import('../lib/compose.mjs')
 const {clean}=await import('../lib/cleanup.mjs')
 const {createCanvas}=await import('@napi-rs/canvas')
 const page=createCanvas(800,1000),ctx=page.getContext('2d')
 ctx.fillStyle='#192234'
 ctx.fillRect(0,0,800,1000)
 const logo={jp:'天空冒険坊々',ocrScore:.68,w:380,h:90,x:10,y:15}
 matchHeading([{jp:'第9話再会',ocrScore:.9},logo],{native:'僕の天空冒険物語'},800)
 const line={jp:'行くぞ！',ocrScore:.99}
 const tx=new Translator('',{profile:'fast',instant:true})
 const prompts=[]
 tx.ask=async p=>{prompts.push(p);return JSON.stringify([prompts.length===1?'Sky Adventures':"Let's go!"])}
 await tx.translate([logo,line],{},true,{history:['友達 → Friend']})
 assert.equal(prompts.length,2)
 assert.doesNotMatch(prompts[0],/Friend/)
 assert.doesNotMatch(prompts[1],/Sky Adventures/)
 assert.deepEqual(tx.previous,["Let's go!"])
 const out=await clean(page,{s:1,blocks:[logo]},null,{})
 updateLayout([logo])
 assert.equal(logo.fill,'keep')
 assert.ok(logo.box.h<logo.h/2&&logo.box.w>logo.w*.9)
 assert.deepEqual(out.getContext('2d').getImageData(150,44,1,1).data,ctx.getImageData(150,44,1,1).data)
})

import {hints,senses} from '../lib/dictionary.mjs'
test('short loanwords use complete dictionary nouns and respect series names',()=>{
 assert.match(hints(['コンビニに行こう']),/convenience store/)
 assert.match(hints(['ラノベを読む']),/light novel/)
 assert.equal(hints(['コンビニに行こう'],{コンビニ:'Shop'}),'')
 assert.equal(hints(['スーパーコンビニに行こう']),'')
 assert.equal(hints(['リモコンを取って']),'')
})
test('the model gets possible senses and unmodified Japanese for skills and idioms',()=>{
 for(const term of ['鬼神','魔神','吸収','狂化','空気を読め','限界突破','聖女']){
   assert.equal(mangaReading(term),term)
 }
 assert.equal(senses('鬼神'),'Demon God')
 assert.match(hints(['【狂化】']),/berserk/)
 assert.match(hints(['空気を読め！']),/situation/)
 assert.equal(hints(['【狂化】'],{狂化:'Override'}),'')
 assert.equal(hints(['鬼神社に行こう']), '')
 assert.equal(hints(['【ＡＢＣ１２】']), '')
})
test('unseen terms are passed to the model without output substitution',async()=>{
 for(const opts of [{instant:true,profile:'fast'},{profile:'fast'},{profile:'quality'}]){
   const tx=new Translator('.',opts),calls=[]
   tx.ask=async prompt=>{calls.push(prompt);return '["My power awakens!"]'}
   const b={jp:'【狂化】が発動！',confidence:1,ocrScore:1}
   await tx.translate([b])
   assert.equal(calls.length,1)
   assert.match(calls[0],/【狂化】が発動/)
   assert.match(calls[0],/berserk/)
   assert.equal(b.en,'My power awakens!')
 }
})

import {indexGlossary} from '../lib/genre.mjs'
import {applyReview,parseReview} from '../lib/review.mjs'
test('conflicting RPG senses stay open and metadata stays out of dialogue',()=>{
 const map=indexGlossary('5,12 Skills,Cast,詠唱,x\n6,12 Skills,Chant,詠唱,x\n7,13 Classes,Alchemist,錬金術師,x')
 assert.equal(map.has('詠唱'),false)
 assert.equal(map.get('錬金術師').en,'Alchemist')
 assert.equal(map.get('冒険者').en,'Adventurer')
 const blocks=[{jp:'行くぞ',en:'Let’s go!'},{jp:'何',en:'What?'}]
 assert.throws(()=>applyReview(parseReview('L1|Boy|Come on!\nL2|What?!|The speaker is startled.|'),blocks))
 assert.deepEqual(blocks.map(b=>b.en),['Let’s go!','What?'])
})

test('split questions keep the reaction and following bubbles in order',async()=>{
 const b=['そんな力で勝てると','思うのか？','えッ…','もう行こう'].map((jp,i)=>({jp,x:200,y:40+120*i,h:100,w:28,ocrScore:1}))
 const tx=new Translator('',{instant:true,profile:'fast'})
 tx.ask=async(p,l,n)=>{
   assert.equal(n,3)
   return JSON.stringify(['You really think you can win with that power?', 'Huh?', 'Let’s go.'])
 }
 await tx.translate(b)
 assert.equal(b[0].en+' '+b[1].en,'You really think you can win with that power?')
 assert.equal(b[2].en,'Huh?')
 assert.equal(b[3].en,'Let’s go.')
})

test('valid source labels survive batch validation without a retry',async()=>{
 for(const term of ['【魔術】','[魔術]']){
   const tx=new Translator('',{instant:true,profile:'fast'})
   const blocks=['これは'+term+'だ','見ろ！'].map(jp=>({jp,ocrScore:1}))
   let calls=0
   tx.ask=async()=>{calls++;return JSON.stringify(['This is [Magic].','Look!'])}
   await tx.translate(blocks)
   assert.equal(calls,1)
   assert.deepEqual(blocks.map(b=>b.en),['This is “Magic”.','Look!'])
 }
})

test('unrelated specialist senses and conflicting idioms do not steer a scene',()=>{
 assert.match(hints(['【召喚】を使った']),/summoning/)
 assert.doesNotMatch(hints(['【召喚】を使った']),/subpoena/)
 assert.match(hints(['気を付けて！']),/care/)
 assert.doesNotMatch(hints(['気を付けて！']),/attention!/)
 assert.equal(hints(['ここに来てくれ']), '')
 assert.equal(hints(['手を出すな']), '')
})

test('split subjects stay with their verbs only within the same detector box',()=>{
 const pair=()=>['姉さんが','選んだ剣だ'].map((jp,i)=>({jp,x:60-20*i,y:42,w:20,h:110,confidence:.95,ocrScore:.99}))
 const b=pair()
 joinComplements(b)
 assert.deepEqual(b.map(a=>a.jp),['姉さんが選んだ剣だ'])
 for(const edit of [{confidence:.9},{panel:1},{speaker:'A'},{approved:'Fixed'},{sourceEdited:true},{extra:true},{ocrScore:.7}]){
   const parts=pair()
   Object.assign(parts[1],edit)
   joinComplements(parts)
   assert.equal(parts.length,2)
 }
 const names=pair()
 joinComplements(names,{姉さん:'Sis'})
 assert.equal(names.length,2)
})
test('unmatched closing punctuation on a possessive term is paired only in the prompt',()=>{
 assert.match(mangaReading('佐藤の魔術”を'),/の“魔術”を$/)
 assert.equal(mangaReading('”始まり”'), '”始まり”')
})

test('compound evidence supports labels without leaking alternatives into the prompt',()=>{
 assert.match(hints(['【鑑定】']),/appraisal/)
 assert.match(hints(['【治癒魔法】']),/healing magic/)
 assert.doesNotMatch(hints(['【治癒魔法】','【演算】','【吸収】']),/[+\/]/)
})

test('a specialist term uses the same sense for different owners',()=>{
 const first=hints(['彼の【演算】'])
 assert.match(first,/calculation/i)
 assert.equal(first,hints(['私の【演算】で']))
 assert.equal(hints(['彼の【演算】'],{演算:'Computation'}),'')
})

import {consensus} from '../lib/reading-consensus.mjs'
test('a repeated OCR alternative requires agreement across all three crops',async()=>{
 for(const evidence of [true,false]){
   const jp='航海中に船で海を渡った'
   const b={x:100,y:80,w:50,h:150,jp:'航海中に船で毎を渡った',ocrScore:.94,
     ocrAlternatives:evidence?[['航海中に船で','毎','海']]:[]}
   const before=b.jp
   await consensus({width:500,height:500},[b],{ocr:async(_,q)=>{
     assert.equal(q.length,3)
     q.forEach(v=>Object.assign(v,{jp,ocrScore:.98}))
   }})
   assert.equal(b.jp,evidence?jp:before)
 }
})

test('column evidence must match the full suffix and include the disputed character',async()=>{
 const prefix='試験を終えてから二度目の試'
 const jp=prefix+'険に合格した'
 const page={width:500,height:500}
 for(const agree of [true,false]){
   const b={x:100,y:80,w:48,h:260,jp,ocrScore:.96,ocrAlternatives:[[prefix,'険','験']]}
   await consensus(page,[b],{ocr:async(_,q)=>{
     assert.equal(q.length,3)
     q.forEach((v,i)=>Object.assign(v,{jp:agree||i?'二度目の試験に合格した':'二度目の試険に合格した',ocrScore:.99}))
   }})
   assert.equal(b.jp,agree?prefix+'験に合格した':jp)
 }
})

import {genre} from '../lib/genre.mjs'
test('a voicing hint requires agreement with a title in the same sentence',()=>{
 const original=genre.get('ヒール')
 try{
   genre.set('ヒール',{en:'Heal'})
   assert.match(hints(['【治癒魔法】でビール']),/ビール≈ヒール/)
   assert.doesNotMatch(hints(['【治癒魔法】です。ビールを飲もう']),/ビール/)
   assert.doesNotMatch(hints(['【召喚】でビール']),/ビール/)
   assert.doesNotMatch(hints(['【治癒魔法】でビール'],{ビール:'Beer'}),/ヒール/)
 }finally{
   if(original)genre.set('ヒール',original)
   else genre.delete('ヒール')
 }
})
test('a continuing sentence can span several adjacent columns from one detector box',()=>{
 const pair=()=>['協力してこそ','成功するのです'].map((jp,i)=>({jp,x:i?0:40,y:8,w:i?40:90,h:210,origin:1,confidence:.95,ocrScore:.98}))
 const b=pair()
 joinComplements(b)
 assert.deepEqual(b.map(a=>a.jp),['協力してこそ成功するのです'])
 for(const edit of [{origin:2},{y:10},{jp:'別の人！',speaker:'Other'},{sourceEdited:true},{jp:'「別の会話」'}]){
   const parts=pair()
   Object.assign(parts[1],edit)
   joinComplements(parts)
   assert.equal(parts.length,2)
 }
})
test('separate a drawn out call from a repeated name without changing the source',async()=>{
 for(const instant of [true,false]){
   const tx=new Translator('',{instant,profile:'fast'})
   const calls=[]
   tx.ask=async s=>{calls.push(s);return JSON.stringify(['Hey, Mirena...','Mirena has left.'])}
   const items=['ねぇミレナ...','ミレナは帰った'].map(jp=>({jp,ocrScore:1}))
   await tx.translate(items)
   assert.equal(items[0].jp,'ねぇミレナ...')
   assert.equal(calls.length,1)
   assert.match(calls[0],/ねぇ、ミレナ/)
 }
})
test('preserve prohibitions while separating a conversational particle',async()=>{
 for(const instant of [true,false]){
   const tx=new Translator('',{instant,profile:'fast'})
   const calls=[]
   tx.ask=async s=>{calls.push(s);return JSON.stringify(['Run.','Right.','Do not swim.'])}
   await tx.translate(['走れ','そうだな','泳ぐな'].map(jp=>({jp,ocrScore:1})))
   assert.equal(calls.length,1)
   assert.match(calls[0],/そうだ、な/)
   assert.match(calls[0],/泳ぐな/)
 }
})
test('a later group on the same page can confirm a call without an extra request',async()=>{
 const tx=new Translator('',{instant:true,profile:'fast'})
 const calls=[]
 tx.ask=async(s,limit,n)=>{calls.push(s);return JSON.stringify(Array(n).fill('That seems fine.'))}
 const items=['ねぇミレナ...','まだか','待つよ','そこだ','帰るぞ','ミレナはもう行った'].map(jp=>({jp,ocrScore:1}))
 await tx.translate(items)
 assert.equal(calls.length,2)
 assert.match(calls[0],/ねぇ、ミレナ/)
 assert.equal(items[0].jp,'ねぇミレナ...')
})
test('a vertical name split into single characters needs aligned evidence in one region',()=>{
 const make=()=>[...'ミレナ'].map((jp,i)=>({jp,origin:7,x:30+i,y:20+31*i,w:24,h:22,ocrScore:.99}))
 const a=make()
 joinComplements(a)
 assert.equal(a.length,1)
 assert.equal(a[0].jp,'ミレナ')
 assert.deepEqual([a[0].x,a[0].y,a[0].w,a[0].h],[30,20,26,84])
 for(const change of [{origin:8},{x:120},{ocrScore:.4},{sourceEdited:true},{extra:true},{speaker:'Other'},{y:150}]){
   const b=make()
   Object.assign(b[1],change)
   joinComplements(b)
   assert.equal(b.length,3)
 }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {dialoguePunctuation,dialogueSubjects,instantHistory} from '../lib/translator.mjs'

test('a vertical pause stays distinct from a label or edited punctuation',()=>{
  const b={jp:'走れ:!!',h:150,w:41}
  assert.equal(dialoguePunctuation('Run:!!',b),'Run…!!')
  assert.equal(dialoguePunctuation('Time: 15:00',b),'Time: 15:00')
  for(const flags of [{sourceEdited:true},{w:300},{jp:'走れ!!'}])
    assert.equal(dialoguePunctuation('Run:!!',{...b,...flags}),'Run:!!')
})
import {draftHint} from '../lib/review.mjs'
import {punctuationConsensus} from '../lib/reread.mjs'
import {Vision} from '../lib/vision.mjs'
import {dialogueTopic,standardDialogue,topicContinuation} from '../lib/translator.mjs'
import {stepped} from '../lib/recover-text.mjs'
import {alignReadings} from '../lib/lexicon.mjs'
import {Story} from '../lib/story.mjs'
import {sceneQuestion} from '../lib/dictionary.mjs'

test('a scene question needs a single dictionary sense and a location reply',()=>{
  const pair=['ーー森？','ここには誰もいない'].map(jp=>({jp,ocrScore:.99}))
  assert.equal(sceneQuestion(pair),'森 = forest')
  assert.equal(sceneQuestion(pair,{森:'Mori'}),undefined)
  assert.equal(sceneQuestion([{...pair[0],jp:'ーー山？'},pair[1]]),undefined)
  assert.equal(sceneQuestion([pair[0],{...pair[1],jp:'何だ'}]),undefined)
  assert.equal(sceneQuestion([{...pair[0],sourceEdited:true},pair[1]]),undefined)
  const uncertain=[{...pair[0],ocrScore:.76},pair[1]]
  assert.equal(sceneQuestion(uncertain),undefined)
  assert.equal(sceneQuestion([...uncertain,{jp:'そこは静かだ',ocrScore:.99}]),undefined)
  uncertain.push({jp:'ここは静かだ',ocrScore:.99})
  assert.equal(sceneQuestion(uncertain),'森 = forest')
  uncertain[0].ocrAlternatives=[['ーー','森','林']]
  assert.equal(sceneQuestion(uncertain),undefined)
})

test('a direct address alone cannot establish the actor in a declaration',()=>{
  const first={jp:'エマ！もう待てない',en:"Emma! You can't wait any longer.",ocrScore:.99}
  const end={jp:'行くぞ！',en:"Let's go!",ocrScore:.99}
  assert.equal(draftHint(first,[first,end]),'')
  const explicit={...first,jp:'エマ！君はもう待てない'}
  assert.equal(draftHint(explicit,[explicit,end]),explicit.en)
  first.corrected=true
  assert.equal(draftHint(first,[first,end]),first.en)
})

test('a repeated event can precede the recent ten lines but cannot come from a future page',()=>{
  const ref='猫見かけるとすぐ隠れる'
  const story=Object.assign(Object.create(Story.prototype),{pages:[
    {lines:[{jp:ref},...Array(11).fill({jp:'はい'})]},
    {id:'now',lines:[]},{lines:[{jp:'犬見かけるとすぐ隠れる'}]}
  ],dialogue:p=>p.lines})
  const pair=['猫を見かけた','すぐ隠れられた'].map((jp,index)=>({jp,index,ocrScore:.98}))
  const find=()=>story.eventReferences('now',pair)
  assert.deepEqual(find(),{1:ref})
  story.pages[0].lines[0].en='The cat hides when spotted.'
  assert.deepEqual(find(),{1:ref+' → The cat hides when spotted.'})
  pair[0].jp='犬を見かけた'
  assert.deepEqual(find(),{})
  pair[0].jp='猫を見かけた'
  pair[1].sourceEdited=true
  assert.deepEqual(find(),{})
  pair[1].sourceEdited=false
  story.pages[0].lines.push({jp:'猫見かけるとよく隠れる'})
  assert.deepEqual(find(),{})
})

test('a dictionary compound and its longer form must both support the OCR alternative',()=>{
  const b={jp:'とても非賞に強い',ocrScore:.98,ocrAlternatives:[['とても非','賞','常']]}
  const fix=flags=>{const x={...b,...flags};alignReadings([x]);return x}
  assert.equal(fix({}).jp,'とても非常に強い')
  assert.equal(fix({}).rawOCR,b.jp)
  for(const flags of [{sourceEdited:true},{approved:true},{truncated:true},{ocrAlternatives:[]},{catalogHeading:true}])
    assert.equal(fix(flags).jp,b.jp)
  assert.equal(fix({jp:'とても非賞だ'}).jp,'とても非賞だ')
  assert.equal(fix({jp:'日常に戻る',ocrAlternatives:[['','日','非']]}).jp,'日常に戻る')
})

test('look ahead from the actual group boundary and stop at uncertain text',()=>{
  const todo=['猫だ！','猫だ！','そうか','でも','次'].map(jp=>({jp,ocrScore:.98}))
  assert.deepEqual(topicContinuation(todo,todo[1]),['そうか','でも'])
  assert.deepEqual(topicContinuation(todo,todo.at(-1)),[])
  todo[2].truncated=true
  assert.deepEqual(topicContinuation(todo,todo[1]),[])
})
test('only an unambiguous repeated topic can guide a conditional',()=>{
  const lines=['猫だ！','猫見かけるとすぐ隠れる']
  const items=lines.map(()=>({ocrScore:.99}))
  assert.equal(dialogueTopic(lines,items),'猫')
  assert.equal(dialogueTopic(lines,[items[0],{ocrScore:.7}]),undefined)
  assert.equal(dialogueTopic(['猫だ！','犬見かけるとすぐ隠れる'],items),undefined)
  assert.equal(dialogueTopic(['猫だ！','猫が眠っている'],items),undefined)
  assert.equal(dialogueTopic([...lines,'犬だ！','犬見かけるとすぐ隠れる'],items.concat(items)),undefined)
})

test('emphatic negative retains the quantity and the action',()=>{
  const b={jp:'五時間も待たねぇわ！',ocrScore:.99}
  assert.deepEqual(standardDialogue([b]),['五時間も待たないんだ！'])
  for(const flags of [{sourceEdited:true},{approved:true},{ocrScore:.73},{jp:'そこにいるねぇわ！'}]){
    const line={...b,...flags}
    assert.deepEqual(standardDialogue([line]),[line.jp])
  }
})

test('a narrow upper column and a full paragraph split on the horizontal gutter',()=>{
  const b={x:0,y:0,w:110,h:290,confidence:.98}
  const d={s:1,ox:0,oy:0,seg:new Float32Array(1024*300)}
  const fill=(y,h,x,w)=>{for(let i=y;i<y+h;i++)d.seg.fill(1,1024*i+x,1024*i+x+w)}
  fill(0,115,90,20)
  fill(140,150,0,90)
  assert.deepEqual(stepped(b,d,true).map(r=>[r.x,r.y,r.w,r.h]),[[90,0,20,115],[0,140,90,150]])
  fill(115,25,90,20)
  assert.equal(stepped(b,d,true),undefined)
})

test('OCR separates word confidence from the trailing mark and its copies',async()=>{
  const vocab=['','', '[CLS]','[SEP]','着','い','た','、','!','?']
  const decoder=Object.create(Vision.prototype)
  decoder.vocab=vocab
  for(const [seq,uncertain] of [[[2,4,5,6,7,3],4],[[2,4,5,6,8,8,3],4],[[2,4,5,6,7,3],1]]){
    const b={}
    await decoder.decode([b],{}, {begin:()=>async(_,k)=>{
      const data=new Float32Array(vocab.length).fill(-100)
      data[seq[k-1]]=0
      if(k-1===uncertain)data[9]=-.1
      return {data,dims:[1,1,vocab.length],dispose(){}}
    }})
    assert.ok(b.ocrScore<.96)
    if(b.jp.endsWith('!'))assert.ok(b.endScore>.52&&b.endScore<.53)
    else assert.equal(b.clearClause,uncertain===1?undefined:'着いた、')
  }
})

test('punctuation requires independent agreement on the words and stronger first marks',()=>{
  const b={jp:'大丈夫／／',ocrScore:.87,endScore:.54,w:40,h:200}
  const v={...b,jp:'大丈夫？？',endScore:.81}
  assert.equal(punctuationConsensus(b,[b,v,{...v,endScore:.78}]),v.jp)
  for(const change of [{endScore:.51},{jp:'大丈夫！！'},{jp:'大丈夫／／'},{jp:'不可能？？'},{truncated:true}])
    assert.equal(punctuationConsensus(b,[b,v,{...v,...change}]),undefined)
})

test('a reliable clause can guide visual review despite uncertain punctuation',()=>{
  const b={jp:'走って、',clearClause:'走って、',ocrScore:.9,en:'Run,'}
  assert.equal(draftHint(b,[b]),b.en)
  for(const flags of [{truncated:true},{jp:'泳いで、'},{sourceEdited:true},{reading:'reading'},{clearClause:undefined}])
    assert.equal(draftHint({...b,...flags},[b]),'')
  assert.equal(draftHint(b,[b,{jp:'走れ',en:b.en}]),'')
})

test('a draft cannot supply an unsupported person for an inferred listener',()=>{
 const line={jp:'本当は帰りたくないと思う',en:'You do not want to go home with him.',ocrScore:.998}
 assert.equal(draftHint(line,[line],true),'')
 assert.equal(draftHint({...line,jp:'本当は彼と帰りたくないと思う'},[],true),line.en)
 assert.equal(draftHint(line,[line]),line.en)
})

const source=['悲しいと思うのは自然なことだ','僕の手紙を読んだのは君の悲しいという気持ちがあったからかな？']
const items=source.map(()=>({ocrScore:.99,speaker:'A'}))
test('a quoted fragment keeps source context separate from earlier answers',()=>{
  const history=['ここにいる → Here I am','青い空を見た → I saw a blue sky']
  assert.equal(instantHistory(history,['「青い空」？']),'ここにいる | 青い空を見た')
  assert.equal(instantHistory(history,['「青い海」？']),history.join(' | '))
  assert.equal(instantHistory(history,['「青い空を見た」？']),history.join(' | '))
})
test('a repeated feeling identifies the listener without changing the source',()=>{
  const before=source.slice()
  assert.deepEqual(dialogueSubjects(source,items,true),['君が'+source[0],'君は'+source[1]])
  assert.deepEqual(dialogueSubjects(source,items),['君が'+source[0],source[1]])
  assert.deepEqual(source,before)
  const contrast=['実は帰りたくないと思う','しかしあなたは家に帰った']
  assert.deepEqual(dialogueSubjects(contrast,items),['あなたは'+contrast[0],contrast[1]])
})

test('uncertain, conflicting and edited speech keeps the original subjects',()=>{
  for(const flag of [{speaker:'B'},{approved:true},{corrected:true},{sourceEdited:true},{truncated:true},{ocrScore:.8}]){
    for(const i of [0,1])assert.deepEqual(dialogueSubjects(source,items.with(i,{...items[i],...flag})),source)
  }
  for(const lines of [['寂しいと思うのは当然だ',source[1]],['私が悲しいと思うのは当然だ',source[1]],
    ['実は僕も帰りたくないと思う','しかしあなたは帰った'],['実は帰りたくないと思う','しかし彼は帰った']])
    assert.deepEqual(dialogueSubjects(lines,items),lines)
})

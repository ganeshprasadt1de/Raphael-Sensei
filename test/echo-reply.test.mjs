import {test} from 'node:test'
import assert from 'node:assert/strict'
import {echoReply,questionPair,splitQuestion,separateQuantities,measuredBound} from '../lib/translator.mjs'
import {phoneticReply} from '../lib/dictionary.mjs'
import {standardDialogue,addressTerms,captionInput} from '../lib/translator.mjs'
import {usePortraits} from '../lib/magi.mjs'
import {joinComplements} from '../lib/lexicon.mjs'
test('plural topics stay in one region and emphasis ends at the topic particle',()=>{
 const a={origin:1,jp:'学生は全員教科書がある',y:10,h:120,ocrScore:.99}
 const b={...a,y:160,jp:'辞書はあまり使わない'}
 assert.equal(captionInput(b.jp,b,a,true),'学生は辞書はあまり使わない')
 for(const change of [{origin:2},{speaker:'X'},{y:10},{approved:true}])
   assert.equal(captionInput(b.jp,{...b,...change},a,true),b.jp)
 assert.equal(captionInput('“勇者”は強い',b,a,false),'「勇者」は強い')
 assert.equal(captionInput('“帰れ”と言った',b,a,false),'“帰れ”と言った')
})
test('a known listener before a complete adjective clause gets a pause',()=>{
 const names={ミレナ:'Milena'},b={jp:'ミレナ面白い話があるよ',ocrScore:1}
 assert.deepEqual(addressTerms([b],names),names)
 assert.equal(standardDialogue([b],names)[0],'ミレナ、面白い話があるよ')
 for(const change of [{sourceEdited:true},{jp:'ミレナが来た'},{jp:'ミレナ村に行こう'},{ocrScore:.6}])
   assert.deepEqual(addressTerms([{...b,...change}],names),{})
})

test('one vertical region retains an adjective and its modifier together',()=>{
 const a={origin:3,x:80,y:60,w:40,h:160,confidence:.92,ocrScore:.98,jp:'ひどく'}
 const b={...a,x:30,w:50,jp:'悲しい'}
 for(const change of [{origin:4},{speaker:'B'},{approved:true},{x:29},{ocrScore:.7},{jp:'悲しい？'}]){
   const blocks=[{...a},{...b,...change}]
   joinComplements(blocks)
   assert.equal(blocks.length,2)
 }
 const blocks=[{...a},{...b}]
 joinComplements(blocks)
 assert.deepEqual(blocks,[{...a,x:30,w:90,jp:'ひどく悲しい'}])
})

test('portrait acceleration needs a working runtime and respects opt out',async()=>{
 const quality={review:true,trackCharacters:true}
 assert.equal(await usePortraits(quality,async()=>true),true)
 assert.equal(await usePortraits({...quality,npuPortraits:true},async()=>false),false)
 for(const skip of [{review:false},{trackCharacters:false},{npuPortraits:false}])
   assert.equal(await usePortraits({...quality,...skip},()=>assert.fail('unexpected hardware probe')),false)
})
test('animate counters can refer to the owners of physical evidence',()=>{
 const line=jp=>({jp,ocrScore:1})
 const earlier=line('森で動物見たことある？')
 const b=line('爪痕は3匹以上あるぞ！')
 assert.equal(standardDialogue([earlier,b])[1],'爪痕は少なくとも3匹の動物のものだぞ！')
 assert.equal(standardDialogue([b])[0],'爪痕は少なくとも3匹あるぞ！')
 assert.equal(standardDialogue([{...earlier,ocrScore:.3},b])[1],'爪痕は少なくとも3匹あるぞ！')
 assert.equal(standardDialogue([earlier,line('動物は3匹以上いる。')])[1],'動物は少なくとも3匹いる。')
 assert.equal(standardDialogue([earlier,line('写真は3枚以上ある。')])[1],'写真は少なくとも3枚ある。')
})

test('spoken numeric bounds preserve equality, units and source text',()=>{
 const b={jp:'敵は10人以上いるぞ！',ocrScore:1}
 assert.equal(measuredBound(b),'敵は少なくとも10人いるぞ！')
 assert.equal(measuredBound({...b,jp:'荷物は２個以下でお願いします。'}),'荷物は多くとも２個でお願いします。')
 assert.equal(measuredBound(b,{敵:'enemy'}),b.jp)
 assert.equal(measuredBound({...b,approved:'edited'}),b.jp)
 assert.equal(measuredBound({...b,ocrScore:.6}),b.jp)
 assert.equal(b.jp,'敵は10人以上いるぞ！')
 for(const jp of ['それ以上','5人以上10人以下','2.5秒以上','3人以上ではない','4人未満','3人以上の団体'])
   assert.equal(measuredBound({...b,jp}),jp)
})

test('separate two counted amounts without changing edits or causal phrases',()=>{
 const b={ocrScore:.99},s='選手は一人につき二回挑戦できる。'
 const out=separateQuantities(s,b,{})
 assert.equal(out,'選手は一人につき、二回挑戦できる。')
 assert.equal(separateQuantities(out,b,{}),out)
 assert.equal(separateQuantities('１日につき3枚',b,{}),'１日につき、3枚')
 for(const jp of ['工事中につき通行禁止','一人につき説明します'])assert.equal(separateQuantities(jp,b,{}),jp)
 assert.equal(separateQuantities(s,b,{'選手':'player'}),s)
 for(const changes of [{ocrScore:.6},{sourceEdited:true},{approved:'edited'},{corrected:true}])
   assert.equal(separateQuantities(s,{...b,...changes},{}),s)
})

test('Instant binds a counter to a dictionary noun before a verified verb',()=>{
 const b={ocrScore:.98},s='生徒は一人につき一冊辞書使える'
 assert.equal(separateQuantities(s,b,{},true),'生徒は一人につき一冊の辞書使える')
 for(const jp of ['一冊につき一枚','家族は一日につき一回面会できる','生徒は一人につき一冊の辞書使える','選手は一人につき一個道具箱だ'])
   assert.equal(separateQuantities(jp,b,{},true),jp)
 assert.equal(separateQuantities(s,b,{'辞書':'Dictionary'},true),s)
 assert.equal(separateQuantities(s,{...b,sourceEdited:true},{},true),s)
})

test('a phonetic question must match the preceding term in full',()=>{
 const a={jp:'大きな東京駅だ',ocrScore:1},b={jp:'…トーキョー？',ocrScore:1}
 assert.equal(phoneticReply(a,b,{}),undefined)
 const c={jp:'自動販売機がある',ocrScore:.98},d={jp:'ジドーハンバイキ?',ocrScore:.99}
 assert.equal(phoneticReply(c,d,{}),'自動販売機?')
 assert.equal(phoneticReply(c,{...d,sourceEdited:true},{}),undefined)
 assert.equal(phoneticReply(c,d,{'ジドーハンバイキ':'Machine'}),undefined)
 assert.equal(phoneticReply({...c,ocrScore:.6},d,{}),undefined)
 assert.equal(d.jp,'ジドーハンバイキ?')
})

test('a topic and question in adjacent columns stay together only inside one source box',()=>{
 const a={jp:'新しい先生っていうのは',x:110,y:10,h:200,w:25,origin:1,ocrScore:.98}
 const b={...a,x:85,jp:'どこにいるの？'}
 const pair=(x,y)=>questionPair([x,y],[x,y])
 assert.equal(pair(a,b),0)
 assert.equal(pair(a,{...b,origin:2}),-1)
 assert.equal(pair(a,{...b,approved:'Where?'}),-1)
 assert.equal(pair(a,{...b,speaker:'B'}),-1)
 const words='Where is the new teacher?'
 assert.equal(splitQuestion(words,a,b).join(' '),words)
})

test('a reply echoes two distinct thoughts across a group boundary',()=>{
 const [a,b,c]=['明日は試合に出る','監督に選ばれた','選ばれたから試合に出る…か'].map(jp=>({jp,ocrScore:1}))
 assert.equal(echoReply(a,b,c),true)
 assert.equal(echoReply(a,b,{...c,jp:'選ばれたから行く…か'}),false)
 assert.equal(echoReply(a,b,{...c,jp:'選ばれたから試合に出る'}),false)
 assert.equal(echoReply(a,{...b,ocrScore:.6},c),false)
 assert.equal(echoReply(a,{...b,speaker:'A'},{...c,speaker:'A'}),false)
 assert.equal(echoReply(a,b,{...c,sourceEdited:true}),false)
 assert.equal(echoReply(undefined,b,c),false)
})

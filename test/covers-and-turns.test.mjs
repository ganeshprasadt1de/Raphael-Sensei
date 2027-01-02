import test from 'node:test'
import assert from 'node:assert/strict'
import {coverName,coverSource} from '../lib/covers.mjs'
import {localizeAddress,shortAddresses,trackPage,linkPortraits,resolveSpeakers} from '../lib/characters.mjs'
import {standardDialogue} from '../lib/translator.mjs'

test('cover must belong to the exact manga and host',()=>{
 const cover='https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx123-aB.jpg'
 assert.equal(coverSource({id:123,cover}),cover)
 assert.equal(coverSource({id:12,cover}),undefined)
 assert.equal(coverSource({id:123,cover:cover.replace('anilist.co','anilist.co.example.org')}),undefined)
 assert.notEqual(coverName('月'),coverName('太陽'))
})
const line=(jp,en,index=0)=>({index,jp,en,on:true,ocrScore:.99,flags:[]})
test('a Japanese call names the listener and preserves manual decisions',()=>{
 const b={...line('ねえミカ！','Hey, Mika!'),speaker:'Mika'}
 const copy={...b,index:1}
 resolveSpeakers([b,copy],new Set([1]))
 assert.equal(b.addressee,'Mika')
 assert.equal(b.speaker,undefined)
 assert.equal(copy.speaker,'Mika')
})
test('comparison objects cannot supply the speaker of the preceding clause',()=>{
 const a={...line('似ている','You look like…'),speaker:'Rosa',speakerId:'p'}
 const b={...line('私が救ったローザに','Rosa, the girl I saved.',1),comparisonStart:0,speaker:'Rosa'}
 resolveSpeakers([a,b],new Set())
 assert.equal(a.speaker,undefined)
 assert.equal(b.speaker,undefined)
})
test('a named request and reply cannot share the same face',()=>{
 const previous={...line('来ました','I am here.'),speaker:'Rosa',speakerId:'a'}
 const question={...line('できる？','Can you?',1),speaker:'John',speakerId:'b',addressee:'Rosa'}
 const reply={...line('はい！','Yes!',2),speaker:'John',speakerId:'b'}
 resolveSpeakers([previous,question,reply],new Set())
 assert.equal(reply.speaker,'Rosa')
 assert.equal(reply.speakerId,'a')
})
test('ambiguous and already propagated portrait matches stay unlinked',()=>{
 const p=id=>({id,chapter:1,cast:[{key:id,rect:[0,0,20,20],v:[1,0]}],det:{blocks:[{on:true,person:{index:0,score:.97}}]}})
 const a=p('a'),b=p('b'),c=p('c')
 linkPortraits(b,[a])
 assert.equal(b.cast[0].match,'a')
 linkPortraits(c,[b])
 assert.equal(c.cast[0].match,undefined)
 a.cast.push({...a.cast[0],key:'twin'})
 linkPortraits(c,[a])
 assert.equal(c.cast[0].match,undefined)
})
test('contrast preserves whose message has already been delivered',()=>{
 const b=line('メイさんの伝言は伝えたけど僕の分が残っている','')
 assert.deepEqual(standardDialogue([b,{...b,approved:true}]),['メイさんの伝言を伝えたけど、僕自身の伝言はまだ伝えていない',b.jp])
})

test('two introductions in one frame cannot both identify one detected person',()=>{
 const rect={x:5,y:5,w:25,h:50}
 const blocks=[{...line('僕はロベルト','I’m Robert.'),...rect},{...line('マリアと申します','My name is Maria.',1),...rect,x:60}]
 const tracks={panels:[{x:0,y:0,w:100,h:100}],texts:blocks.map(b=>({...b,links:[.99],dialog:.98})),people:[{...rect,x:35,appearance:Buffer.from(new Float32Array([1,0]).buffer).toString('base64')}],affinity:[[1]]}
 const cast=trackPage({id:'abc',det:{blocks},tracks},{})
 assert.equal(cast[0].name,undefined)
 resolveSpeakers(blocks,new Set())
 assert.deepEqual(blocks.map(b=>b.speaker),['Robert','Maria'])
})

test('short addresses require a longer name in context and respect saved spellings',()=>{
 const b=line('マリさんは？','Where is Marika?')
 const prior=[line('マリカ・ヤマダ','Marika Yamada')]
 const untouched={...b}
 shortAddresses([b],[],{})
 assert.deepEqual(b,untouched)
 shortAddresses([b],prior,{'マリ':'Marika'})
 assert.deepEqual(b,untouched)
 shortAddresses([b],prior,{})
 assert.equal(b.en,'Where is Mari?')
})

test('role appointments differ from responsibility for objects',()=>{
 const lines=['部の主将を任されている','車を任されている','代表を任されていてね','責任者を任されていた'].map(jp=>line(jp,''))
 assert.deepEqual(standardDialogue(lines),['部の主将に任命されている','車を任されている','代表に任命されていてね','責任者を任されていた'])
})

test('conflicting identities cannot leak into chapter summaries or relationships',()=>{
 const scene={cast:[['Rosa','hat'],['Peter','suit']],links:[['Rosa','sees','Peter']],summary:'Rosa is talking.'}
 const a={...line('ローザ殿！','Lady Rosa!'),speaker:'Rosa'}
 resolveSpeakers([a],new Set(),scene)
 assert.deepEqual(scene.cast,[['Peter','suit']])
 assert.deepEqual(scene.links,[])
 assert.equal(scene.unverifiedSummary,'Rosa is talking.')
 assert.equal(scene.summary,'')
})
test('unpunctuated acknowledgement before a question stays separate',()=>{
 assert.deepEqual(standardDialogue([line('はいなんでしょう？','')]),['はい、何でしょう？'])
})

test('split comparisons mark the source of a rejected name in the scene',()=>{
 const scene={cast:[['Hana','hat']],links:[],summary:'Hana waves.'}
 const a={...line('似ている','You look like…'),speaker:'Hana',speakerId:'p'}
 const b={...line('僕が助けたハナに','Hana, the girl I helped.',1),comparisonStart:0,speaker:'Hana'}
 resolveSpeakers([a,b],new Set(),scene)
 assert.deepEqual(scene.uncertainNames,['Hana'])
 assert.equal(scene.summary,'')
})

import {checkAttribution} from '../lib/attribution.mjs'
test('a titled third person does not become the recurring speaker',()=>{
 const scene={cast:[['Rosa','hat']],links:[],summary:'Rosa is talking.'}
 const a={...line('王女ローザが到着した','Princess Rosa arrived.'),speaker:'Rosa'}
 const b={...line('僕は帰る','I am leaving.',1),speaker:'Rosa'}
 checkAttribution([a,b],scene,new Set())
 assert.equal(a.speaker,undefined)
 assert.equal(b.speaker,undefined)
 assert.equal(b.speakerSuggestion,'Rosa')
})

test('a trailing vocative follows the verified spelling and honorific setting',()=>{
 const b=line('マリさんに来て欲しい','Could you come, Mari-ansi?')
 localizeAddress(b,{'マリ':'Mari'},true)
 assert.equal(b.en,'Could you come, Mari-ansi?')
 localizeAddress(b,{'マリ':'Mari'},false)
 assert.equal(b.en,'Could you come, Mari?')
})

test('a reported victim needs separate evidence to become a speaker',()=>{
 const scene={cast:[['Hana','hat']],links:[],summary:'Hana jumps.'}
 const a={...line('どこ？','Where?'),speaker:'Hana'}
 const b=line('ハナを殺したのは誰だ','Who killed Hana?',1)
 resolveSpeakers([a,b],new Set(),scene)
 assert.equal(a.speaker,undefined)
 assert.equal(a.speakerSuggestion,'Hana')
 const confirmed={...a,speaker:'Hana'}
 resolveSpeakers([confirmed,b],new Set([0]),scene)
 assert.equal(confirmed.speaker,'Hana')
})

import {checkAppearance} from '../lib/attribution.mjs'
test('monochrome panels cannot establish a colour based identity',()=>{
 const scene={cast:[['Pink-haired girl','coat']],links:[],summary:'Pink-haired girl runs.'}
 const a={...line('何？','What?'),speaker:'Pink-haired girl',person:{speech:.2}}
 const b={...a,index:1}
 const page={width:64,height:64,getContext:()=>({getImageData:()=>({data:new Uint8Array(256)})})}
 checkAppearance(page,[a,b],scene,new Set([1]))
 assert.equal(a.speaker,undefined)
 assert.equal(a.person,undefined)
 assert.equal(b.speaker,'Pink-haired girl')
 assert.equal(scene.unverifiedCast[0][0],'Pink-haired girl')
 assert.equal(scene.summary,'')
})

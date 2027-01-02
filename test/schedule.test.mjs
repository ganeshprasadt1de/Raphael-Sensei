import test from 'node:test'
import assert from 'node:assert/strict'
import {automatic,winner,bestControl} from '../lib/schedule.mjs'
const opts={review:true,trackCharacters:true,profile:'quality',gpu:'auto'}
const hw={gpu:{name:'example'},freeRamGiB:12,freeWithinTargetMiB:8000}
const samples=[false,true,true,false].map((npu,i)=>({npu,pages:5,portraits:7,match:true,
 first:npu?8:10,ready:npu?[7,31,42,70,90]:[9,33,45,75,99],total:[110,91,93,100][i]}))
const plan={key:'current',samples}
test('a slower calibration cannot erase the fastest matching control',async()=>{
 const best=bestControl(samples,{first:9,total:95,ready:[8,32,41,72,93]})
 assert.deepEqual(bestControl(samples,best),best)
 assert.equal(await automatic(opts,hw,{...plan,best},()=>assert.fail()),false)
})
test('only full Quality comparisons can authorize acceleration',async()=>{
 assert.equal(await automatic(opts,hw,plan,async()=>'current'),true)
 assert.equal(await automatic(opts,hw,plan,async()=>'updated'),false)
 const skip=()=>assert.fail('unnecessary hardware check')
 for(const change of [{profile:'fast'},{instant:true},{review:false},{npuPortraits:false},{gpu:'cpu'},{trackCharacters:false}])
   assert.equal(await automatic({...opts,...change},hw,plan,skip),false)
 for(const change of [{gpu:null},{freeRamGiB:4},{freeWithinTargetMiB:0}])
   assert.equal(await automatic(opts,{...hw,...change},plan,skip),false)
 for(const record of [null,{}, {key:'old',samples:[]}])assert.equal(await automatic(opts,hw,record,skip),false)
})
test('reject a slower second trial, a first page regression or a change to any output',()=>{
 assert.ok(winner(samples))
 for(const change of [{first:11},{ready:[7,31,46,70,90]},{ready:null},{total:98},{total:102},{total:NaN},{match:false},{pages:4},{portraits:0},{portraits:6},{npu:false}])
   assert.equal(winner(samples.with(2,{...samples[2],...change})),false)
 assert.equal(winner(samples.slice(1)),false)
})

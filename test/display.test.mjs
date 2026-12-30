import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {displayBands,agreedReading} from '../lib/display.mjs'

test('display readings require a strict majority and confident evidence',()=>{
  const a=['文字',.97],b=['漢字',.94]
  assert.equal(agreedReading([a,b,a,b]),undefined)
  assert.equal(agreedReading(Array(4).fill(['文字',.7])),undefined)
  assert.equal(agreedReading([a,b,a,['文字、',.85]]).jp,'文字')
})

test('dialogue and approved text cannot be displaced by display lettering',async()=>{
  for(const block of [{extra:false},{extra:true,approved:'Hello'},{extra:true,jp:'文字',ocrScore:.9}]){
    assert.deepEqual(await displayBands(null,null,[block]),[])
  }
})

test('monochrome art does not schedule more OCR',async()=>{
  assert.deepEqual(await displayBands(createCanvas(400,600),null,[]),[])
})

test('colored vertical headings are read together in one batch or left intact on disagreement',async()=>{
  const page=createCanvas(400,600),g=page.getContext('2d')
  g.fillStyle='white'
  g.fillRect(0,0,400,600)
  for(const x of [30,270]){
    g.fillStyle='#0020ef'
    g.fillRect(x,230,92,190)
    g.fillStyle='black'
    g.fillRect(x+10,60,58,150)
  }
  let calls=0
  const vision={ocr(_,boxes){
    assert.equal(boxes.length,16)
    boxes.forEach((b,i)=>{
      b.jp=['これは','未来','への','旅路'][i>>2]
      b.ocrScore=.96
      if(calls&&i<2)b.jp='別人'
    })
    calls++
  }}
  const found=await displayBands(page,vision,[])
  assert.equal(found[0]?.jp,'これは未来への旅路')
  assert.equal(calls,1)
  assert.deepEqual(await displayBands(page,vision,[]),[])
})

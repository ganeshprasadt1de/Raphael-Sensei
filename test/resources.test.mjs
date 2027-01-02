import test from 'node:test'
import assert from 'node:assert/strict'
import {usageGate} from '../lib/gpu-usage.mjs'
import {devicePlan} from '../lib/device.mjs'
import {canOverlap} from '../lib/prepaint.mjs'
import {streamBudget} from '../lib/draft-stream.mjs'
import {trackingWorkers} from '../lib/review-work.mjs'

const card={name:'NVIDIA test',total:8192,free:7100}
const opts={localCUDA:true,threadBudget:12,threads:4,repairThreads:8,ocrThreads:8}
const GiB=2**30
test('a different computer uses its own capacity and three independent defaults',()=>{
 const plan=devicePlan({},[],card,16)
 assert.deepEqual([plan.threadBudget,plan.targetMiB,plan.gpuUsagePercent],[12,6144,75])
 const max=devicePlan({threadPercent:100,gpuMemoryPercent:100,gpuUsagePercent:100},[],card,16)
 assert.deepEqual([max.threadBudget,max.targetMiB,max.gpuUsagePercent],[16,8192,100])
})
test('overlap checks honor the selected free memory thresholds',()=>{
 assert.equal(canOverlap(opts,11000,6*GiB-1),false)
 assert.equal(canOverlap(opts,11000,6*GiB),true)
 assert.equal(canOverlap(opts,7100,6*GiB),false)
 assert.equal(canOverlap({...opts,repairMinRamGiB:4,repairMinVramMiB:7000},7100,4*GiB),true)
 assert.equal(streamBudget(opts,7100,8*GiB),0)
 const lower={...opts,draftMinRamGiB:5,draftMinVramMiB:7000}
 assert.equal(streamBudget(lower,7100,5*GiB),8)
 assert.equal(streamBudget(lower,6999,5*GiB),0)
 assert.equal(streamBudget({...lower,localCUDA:false},7100,5*GiB),0)
 const tracking={trackingMinRamGiB:5,dualTrackingMinRamGiB:7}
 assert.deepEqual([4,5,7].map(n=>trackingWorkers(12,n*GiB,12,0,tracking)),[0,1,2])
})
test('usage target skips polling at 100 and counts existing idle time',()=>{
 let time=0,reads=0,report
 const gate=usageGate((name,done)=>{reads++;report=done},()=>time,ms=>ms)
 assert.equal(gate(card.name,100),undefined)
 assert.equal(gate('Other',75),undefined)
 assert.equal(reads,0)
 assert.equal(gate(card.name),undefined)
 report(100)
 time=100
 assert.equal(gate(card.name),150)
 assert.equal(gate(card.name,100),undefined)
 time=251
 assert.equal(gate(card.name),undefined)
 assert.equal(reads,1)
 time=1000
 gate(card.name)
 report(74)
 assert.equal(gate(card.name),undefined)
 assert.equal(reads,2)
})

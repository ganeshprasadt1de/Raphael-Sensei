import {execFile} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'

// Sample outside the inference path. Only pace new work, never interrupt a kernel.
function sample(name,done){
  execFile('nvidia-smi',['--query-gpu=name,utilization.gpu','--format=csv,noheader,nounits'],
    {windowsHide:true,timeout:1800},(err,out)=>{
      const matches=err?[]:out.trim().split(/\r?\n/).map(s=>s.match(/^(.+),\s*(\d+)$/))
        .filter(m=>m&&m[1].trim()===name&&+m[2]<=100)
      done(matches.length===1?+matches[0][2]:null)
    })
}
export function usageGate(read=sample,now=()=>performance.now(),pause=sleep){
  let next=0,until=0,pending=false,device,limit
  return (name,target=75)=>{
    if(!/nvidia/i.test(name)||!(target>=1&&target<100))return
    const t=now()
    if(device!==name||limit!==target){device=name;limit=target;until=next=0}
    if(!pending&&t>=next){
      next=t+1000
      pending=true
      read(name,value=>{
        pending=false
        if(device!==name||limit!==target)return
        if(value==null){
          next=now()+30000
          console.warn('GPU usage readings unavailable. Continuing without pacing.')
          return
        }
        // Count time spent on CPU or disk toward the idle interval.
        until=now()+1000*Math.max(0,value-target)/Math.max(1,value)
      })
    }
    if(until>t)return pause(until-t)
  }
}
export const gpuWait=usageGate()

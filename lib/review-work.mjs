import {createHash} from 'node:crypto'

// Share only exact inputs within one page. Evaluate every vote.
export function cropReader(session,stats){
  const answers=new Map()
  return {
    get disabled(){return session.disabled},
    close(){answers.clear();return session.close()},
    async infer(image,prompt){
      const key=createHash('sha256').update(image).digest('hex')+':'+prompt
      if(answers.has(key)){
        stats.reused++
        return answers.get(key)
      }
      stats.calls++
      const raw=await session.infer(image,prompt)
      if(raw&&raw.length<=500)answers.set(key,raw)
      return raw
    }
  }
}

// GPU drafting shares its CPU allowance with character recognition. Move
// at most one thread per tracker and keep the active OCR pool intact.
export function draftAllocation(budget,shared,workers,activeOCR=0){
  const shift=workers===2?Math.min(workers,Math.max(0,shared-4)):0
  const draft=shared-shift
  const tracking=workers?Math.min(shared,5,Math.floor((budget+shift-Math.max(4,activeOCR))/workers)):0
  return {draft,tracking,ocr:budget+shift-tracking*workers}
}

export function trackingWorkers(budget,availableBytes,pages,activeOCR=0,opts={}){
  if(budget<8||availableBytes<(opts.trackingMinRamGiB??10)*1024**3||activeOCR>budget-4)return 0
  if(pages>=8&&budget>=12&&activeOCR<=budget-8&&availableBytes>=(opts.dualTrackingMinRamGiB??12)*1024**3)return 2
  return 1
}

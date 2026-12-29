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

export function trackingWorkers(budget,availableBytes,pages,activeOCR=0){
  if(budget<8||availableBytes<10*1024**3||activeOCR>budget-4)return 0
  if(pages>=8&&budget>=12&&activeOCR<=budget-8&&availableBytes>=12*1024**3)return 2
  return 1
}

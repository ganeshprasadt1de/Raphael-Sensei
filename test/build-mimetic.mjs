// Use the same licensed JMdict input as build-jmdict.mjs.
import fs from 'node:fs'
const words=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).words
const marks=new Set(), stems=new Map()
for(const word of words){
 if(!word.sense.some(s=>s.misc.includes('on-mim')))continue
 for(const {text} of word.kana){
  const kana=text.replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96))
  if(!/^[ァ-ヺー]{2,8}$/.test(kana))continue
  if(word.sense.every(s=>s.misc.includes('on-mim')))marks.add(kana)
  // Abbreviated marks need support from independent mimetic entries.
  if(kana.length>=3&&/[リッン]$/.test(kana)){
    const stem=kana.slice(0,-1)
    if(!stems.has(stem))stems.set(stem,new Set())
    stems.get(stem).add(word.id)
  }
 }
}
for(const [stem,entries] of stems)if(entries.size>=2)marks.add(stem)
fs.writeFileSync(new URL('../lib/mimetic.json',import.meta.url),JSON.stringify([...marks].sort())+'\n')

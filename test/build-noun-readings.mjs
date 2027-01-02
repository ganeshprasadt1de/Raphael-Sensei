// MeCab IPADIC, see lib/ipadic-license.txt. Pass the directory containing
// the original EUC-JP noun files. Verify their Git blob IDs before use.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {deflateRawSync} from 'node:zlib'
const entries=new Map()
for(const [file,id] of [['Noun.csv','525d5c682e43e9a42f4dda69c2387116ddfff633'],
                       ['Noun.verbal.csv','6adab1d7a053618c15000db3ba1af47f8afe22ea']]){
 const bytes=fs.readFileSync(path.join(process.argv[2],file))
 if(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==id)throw Error(file)
 for(const line of new TextDecoder('euc-jp').decode(bytes).split(/\r?\n/)){
   const row=line.split(','),key=row[0]
   if(!/^[一-龯]{1,6}$/.test(key))continue
   if(!entries.has(key))entries.set(key,new Set())
   for(const reading of row.slice(11,13))if(/^[ァ-ヶー]+$/.test(reading))entries.get(key).add(reading)
 }
}
const groups=Array.from({length:256},()=>({}))
for(const [word,set] of entries)if(set.size)groups[word.charCodeAt(0)&255][word]=[...set]
const index=Buffer.alloc(257*4)
let pos=index.length
const data=groups.map((group,i)=>{
 index.writeUInt32LE(pos,i*4)
 const chunk=deflateRawSync(JSON.stringify(group))
 pos+=chunk.length
 return chunk
})
index.writeUInt32LE(pos,256*4)
fs.writeFileSync(new URL('../lib/noun-readings.bin',import.meta.url),Buffer.concat([index,...data]))

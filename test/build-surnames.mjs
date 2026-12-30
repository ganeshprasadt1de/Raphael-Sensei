// Run from the project root with the path to MeCab's mecab-ipadic directory.
// Source revisions and license are recorded in lib/surnames.mjs and lib/ipadic-license.txt.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

function rows(file,sha){
 const bytes=fs.readFileSync(path.join(process.argv[2],file))
 const id=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
 if(id!==sha)throw Error('Unexpected IPADIC revision for '+file)
 return new TextDecoder('euc-jp',{fatal:true}).decode(bytes).trim().split(/\r?\n/).map(s=>s.split(','))
}
function unique(records,allow){
 const readings=new Map()
 for(const [key,,,,,,,,,,,kana] of records){
   if(!/^[一-龯]{2,4}$/.test(key))continue
   if(!readings.has(key))readings.set(key,new Set())
   readings.get(key).add(kana)
 }
 const out={}
 for(const [key,set] of readings){
   const [kana]=set
   if(set.size===1&&allow(key,kana))out[key]=kana
 }
 return out
}
export function generate(){
 const people=rows('Noun.name.csv','963594d122f474146a3acba4abe70e2d71104289')
 const families=people.filter(r=>r[7]==='姓')
 const valid=new Set(families.map(r=>r[11]).filter(k=>/^[ァ-ヶ]{3,8}$/.test(k)))
 const names=unique(families,(_,k)=>valid.has(k))
 const known=new Set(Object.values(names))
 const extra=[...valid].filter(k=>!known.has(k))
 const places=unique(rows('Noun.place.csv','3475832240d2cb048e11e24cdb8cfaf4ce5d21b9'),(key,k)=>!names[key]&&valid.has(k))
 const common=new Set(rows('Noun.csv','525d5c682e43e9a42f4dda69c2387116ddfff633').map(r=>r[0]))
 const ambiguous=[...Object.keys(names),...Object.keys(places)].filter(k=>common.has(k))
 const given=[...new Set(people.filter(r=>r[7]==='名'&&/^[ァ-ヶ]{2,5}$/.test(r[11])).map(r=>r[11]))]
 return {names,extra,places,ambiguous,given}
}
if(import.meta.main&&process.argv[2])fs.writeFileSync('lib/surnames.json',JSON.stringify(generate())+'\n')

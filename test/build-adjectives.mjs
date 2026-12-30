// MeCab IPADIC Adj.csv, distributed under lib/ipadic-license.txt.
// https://raw.githubusercontent.com/taku910/mecab/master/mecab-ipadic/Adj.csv
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
const bytes=fs.readFileSync(process.argv[2])
if(createHash('sha256').update(bytes).digest('hex')!=='5a654779dd6e5eb8e4c1309779bc4b344298a6418c982a357cf49ea7ae425f36')throw Error('Unexpected Adj.csv version')
const forms=new Map(),other=new Set()
for(const [file,expected] of [
 ['Noun.demonst.csv','eb4743b16020cf9af4c55e97e29e8aac1e504dc8ab1a0b207bea763022c2f615'],
 ['Interjection.csv','58faea7cb83deda9f04d3a9db93082ea4afc7af8cd8f2513f9a030b415a38fa3']
]){
 const data=fs.readFileSync(path.join(path.dirname(process.argv[2]),file))
 if(createHash('sha256').update(data).digest('hex')!==expected)throw Error('Unexpected '+file+' version')
 for(const line of new TextDecoder('euc-jp',{fatal:true}).decode(data).split(/\r?\n/)){
   other.add(line.split(',')[0].replace(/[ぇー]+$/,''))
 }
}
const vowels=new Map()
for(const row of ['あかがさざただはばぱまら','おこごそぞとどほぼぽもろ']){
 for(const [i,c] of [...row].entries())vowels.set(c,'えけげせぜてでへべぺめれ'[i])
}
// Only independent adjectives. Exclude the nasal row because of negative
// endings and sentence particles, and discard ambiguous contractions.
for(const line of new TextDecoder('euc-jp',{fatal:true}).decode(bytes).split(/\r?\n/)){
 const [word,,,,,kind,,,,,root]=line.split(',')
 if(kind!=='自立'||word!==root||!/^([ぁ-ん一-龯]+)い$/.test(word)||word.length<3)continue
 const vowel=vowels.get(word.at(-2))
 if(!vowel)continue
 const form=word.slice(0,-2)+vowel+'ぇ'
 if(other.has(form.slice(0,-1))||form.endsWith('てぇ'))continue
 forms.set(form,forms.has(form)&&forms.get(form)!==word?null:word)
}
fs.writeFileSync('lib/adjectives.json',JSON.stringify(Object.fromEntries([...forms].filter(([,word])=>word)))+'\n')

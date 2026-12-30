import fs from 'node:fs'
import {createHash} from 'node:crypto'
import novels from './novel-terms.json' with {type:'json'}

// The author allows local use. Download from the original source during
// installation and leave this file out of the application package.
export const rpg={
 file:'models/RPG_Terms_Glossary_EN_JA_ZH.csv',
 url:'https://raw.githubusercontent.com/yoookuri/rm-text-bridge/392a2e6721ac00113817471de25c0de12c450c53/glossary/RPG_Terms_Glossary_EN_JA_ZH.csv',
 sha256:'21c3518ba19076d92568f765ed3759c8958572fad46b84f8c795c41e44e849ee',
 size:44027
}
export function indexGlossary(csv){
 const choices=new Map()
 for(const row of csv.split(/\r?\n/)){
   // The pinned CSV stores usage notes after the first four fields.
   const [,category,en,jp]=row.split(',')
   if(!/^(?:0[5-7]|09|1[0-5]|18) /.test(category)||!/^[一-龯々ァ-ヺーぁ-ん]{2,18}$/.test(jp)||!/^[a-zA-Z][a-zA-Z '()-]{1,38}$/.test(en))continue
   if(choices.has(jp)&&choices.get(jp)?.en!==en)choices.set(jp,null)
   else choices.set(jp,{en,role:/^(?:13|14) /.test(category)})
 }
 for(const [jp,en] of novels)choices.set(jp,{en,role:true})
 return new Map([...choices].filter(([,v])=>v))
}
const file=new URL('../'+rpg.file,import.meta.url)
const csv=fs.existsSync(file)?fs.readFileSync(file):null
export const installed=!!csv&&createHash('sha256').update(csv).digest('hex')===rpg.sha256
export const genre=indexGlossary(installed?csv.toString():'')

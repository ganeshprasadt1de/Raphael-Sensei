// Use the original submitted ZIP and the signed download from Mozilla.
// Firefox checks the signature when installing the update.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import Zip from 'adm-zip'

const [submission,download]=process.argv.slice(2)
assert(submission&&download,'Run node extension/firefox-update.mjs submitted.zip signed.xpi')
const expected=new Zip(submission),bytes=fs.readFileSync(download),signed=new Zip(bytes)
const {version,browser_specific_settings:{gecko}}=JSON.parse(expected.readAsText('manifest.json'))
const id='reader@raphael-sensei.local'
const address='https://raw.githubusercontent.com/ganeshprasadt1de/Raphael-Sensei/main/extension/updates.json'
assert.equal(gecko.id,id)
assert.equal(gecko.update_url,address)
assert.match(version,/^\d+\.\d+\.\d+$/)
const names=new Set(expected.getEntries().map(e=>e.entryName))
assert(names.size===expected.getEntries().length&&names.size>0)
for(const name of names){
  assert(!name.startsWith('META-INF/'))
  assert(expected.readFile(name).equals(signed.readFile(name)),name+' differs from submission')
}
for(const name of ['manifest.mf','mozilla.sf','mozilla.rsa','cose.manifest','cose.sig']){
  const file='META-INF/'+name
  assert(signed.readFile(file)?.length,'Missing '+file)
  names.add(file)
}
assert.equal(signed.getEntries().length,names.size,'Unexpected XPI entries')
const feed=path.join(import.meta.dirname,'updates.json')
const previous=JSON.parse(fs.readFileSync(feed)).addons[id].updates
const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true})
const file='Raphael-Sensei-'+version+'.xpi'
const update={version,update_link:new URL(file,address).href,
  update_hash:'sha256:'+createHash('sha256').update(bytes).digest('hex'),
  applications:{gecko:{strict_min_version:gecko.strict_min_version}}}
for(const row of previous){
  assert(compare(version,row.version)>=0,'Cannot downgrade a published update')
  if(row.version===version)assert.deepEqual(row,update,'Published versions cannot be replaced')
}
const output=path.join(import.meta.dirname,file)
if(fs.existsSync(output))assert(fs.readFileSync(output).equals(bytes))
else fs.writeFileSync(output,bytes,{flag:'wx'})
const updates=[...previous.filter(row=>row.version!==version),update]
fs.writeFileSync(feed,JSON.stringify({addons:{[id]:{updates}}},null,2)+'\n')
console.log(file,update.update_hash)

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
test('Reader navigation, edition switching, editor targets and zoom',()=>{
 const template=fs.readFileSync(new URL('./reader.template',import.meta.url),'utf8')
 const entries=Array.from({length:13},(_,i)=>({one:'original'+i,two:'lettered'+i,auto:'auto'+i,editor:'edit'+i}))
 const script=template.match(/<script>([\s\S]*?)<\/script>/)[1].replace('/*PAGES*/',JSON.stringify(entries))
 let fit=true
 const el={prev:{},next:{},mode:{value:'two',options:[{},{},{}]},num:{},edit:{},sheet:{classList:{toggle:key=>{assert.equal(key,'fit');fit=!fit}}}}
 const document={getElementById:id=>el[id]}
 vm.runInNewContext(script,{document,window:{scrollTo(){}}})
 assert.equal(el.sheet.src,'lettered0')
 assert.ok(el.prev.disabled&&el.edit.hidden)
 for(const [i,p] of entries.entries()){
   for(const edition of ['one','two','auto']){
     el.mode.value=edition
     el.mode.onchange()
     assert.equal(el.sheet.src,p[edition])
     assert.equal(el.edit.hidden,edition!=='auto')
     assert.equal(el.edit.href,p.editor)
   }
   assert.equal(el.num.textContent,(i+1)+' / 13')
   el.next.onclick()
 }
 assert.ok(el.next.disabled)
 document.onkeydown({key:'ArrowLeft'})
 assert.equal(el.sheet.src,'auto11')
 el.sheet.onclick()
 assert.equal(fit,false)
})

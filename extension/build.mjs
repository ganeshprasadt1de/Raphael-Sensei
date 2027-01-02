import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const Zip=createRequire(import.meta.url)('adm-zip')
const here=import.meta.dirname
// Reuse the PNG entries from the Windows icon at their native sizes.
const ico=fs.readFileSync(path.resolve(here,'../art/Raphael.ico'))
const icons={},assets=new Map()
for(let i=6;i<6+16*ico.readUInt16LE(4);i+=16){
 const size=ico[i],offset=ico.readUInt32LE(i+12)
 if(![16,32,48,64,128].includes(size))continue
 const name='raphael-'+size+'.png'
 icons[size]=name
 assets.set(name,ico.subarray(offset,offset+ico.readUInt32LE(i+8)))
}
for(const browser of ['chrome','firefox']){
 const dir=path.resolve(here,process.argv[2]||'dist',browser)
 fs.mkdirSync(dir,{recursive:true})
 const firefox=browser==='firefox'
 const manifest={manifest_version:3,name:'Raphael Sensei',version:firefox?'1.2.5':'1.2.4',icons,description:'Read manga in English using your paired Raphael Sensei computer.',
 ...firefox&&{content_security_policy:{extension_pages:"script-src 'self'; object-src 'none'; base-uri 'none'"}},
 ...!firefox&&{host_permissions:['http://127.0.0.1/*'],key:'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxeOL1P0UIq+Z7Msoq0lo+Fd81P71LNfKjLifsqXo4EKUvwcWp5l6Tv45L4iQu4S6OBiWBIHhJLbG7kTEHYbRBhsnCNiK9CnhLFWK+q5EjEajl4wvKX/VJ7jZhKBCF7QXsFEpK17ntJB+Mrb2V2Ns4GNcaSzDVFJH7qwQv029gxDgIzHkqyAw2x0M9w7aAuZj5BSceYnIKQavNWeWGorQw6ZNmBzwi29Rc2PtNJKWu+nk0ASfPLahhIk7NwnCxxKRIpAsSDvetayUzC026GhVRYVznxD0K9wKnIIDCP4UdH1zagwFY6e3CdJXdHCBfehL2JZw7PWsI6TbltguGSiNewIDAQAB'},
 action:{default_icon:icons,default_popup:'popup.html',default_title:'Raphael Sensei'},
 permissions:['activeTab','scripting','storage',...(firefox?[]:['alarms'])],
 optional_host_permissions:['http://*/*','https://*/*'],
 background:firefox?{scripts:['background.js']}:{service_worker:'background.js'},
 ...firefox&&{browser_specific_settings:{gecko:{id:'reader@raphael-sensei.local',
   update_url:'https://raw.githubusercontent.com/ganeshprasadt1de/Raphael-Sensei/main/extension/updates.json',
   strict_min_version:'140.0',data_collection_permissions:{required:['websiteContent']}},gecko_android:{strict_min_version:'142.0'}}}}
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest,null,2))
 const zip=new Zip()
 for(const [name,data] of assets){fs.writeFileSync(path.join(dir,name),data);zip.addLocalFile(path.join(dir,name))}
 for(const file of ['manifest.json','background.js','reader.js','popup.js','popup.html','popup.css']){
   const dest=path.join(dir,file)
   if(file==='reader.js')fs.writeFileSync(dest,fs.readFileSync(path.join(here,file),'utf8').replace('__RAPHAEL_PNG__',assets.get(icons[64]).toString('base64')))
   else if(file!=='manifest.json')fs.copyFileSync(path.join(here,file),dest)
   if(!firefox&&['popup.js','background.js'].includes(file)){
     fs.appendFileSync(dest,'\n'+fs.readFileSync(path.join(here,'desktop-update.js'),'utf8'))
   }
   zip.addLocalFile(dest)
 }
 zip.writeZip(dir+'.zip')
 if(!firefox&&!process.argv[2])fs.copyFileSync(dir+'.zip',path.resolve(here,'../lib/chromium.zip'))
}

// Chromium loads the manifest into memory. Read the committed file on disk
// separately, including from the popup on the first upgrade from older builds.
async function activateDesktopUpdate(){
 const live=api.runtime.getManifest()
 const disk=await (await fetch(api.runtime.getURL('manifest.json'),{cache:'no-store'})).json()
 if(disk.key!==live.key||disk.version===live.version)return false
 const numeric=v=>v.split('.').reduce((n,i)=>n*65536+Number(i),0)
 if(!(numeric(disk.version)>numeric(live.version)))return false
 // Reload clears storage.session. Never write a manual pairing secret to disk.
 const {config}=await api.storage.session.get('config')
 if(config&&!config.local)return false
 const tabs=await api.tabs.query({})
 const busy=await Promise.all(tabs.map(t=>api.tabs.sendMessage(t.id,{action:'status'}).then(r=>r?.enabled,()=>false)))
 if(busy.some(Boolean))return false
 api.runtime.reload()
 return true
}
if(typeof document==='undefined'&&api.alarms){
 const checkUpdate=()=>activateDesktopUpdate().catch(()=>{})
 api.alarms.onAlarm.addListener(a=>{if(a.name==='desktop-update')void checkUpdate()})
 api.alarms.get('desktop-update').then(a=>{if(!a)return api.alarms.create('desktop-update',{periodInMinutes:1})})
 api.runtime.onStartup.addListener(checkUpdate)
 api.runtime.onInstalled.addListener(async()=>{
   if((await api.storage.local.get('autoLocal')).autoLocal)await localConfig().catch(()=>{})
 })
}

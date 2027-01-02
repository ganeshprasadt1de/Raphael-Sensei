'use strict'
const api=globalThis.browser||chrome,$=id=>document.getElementById(id)
const labels={threadPercent:'CPU threads (%)',gpuUsagePercent:'GPU use (%)',gpuMemoryPercent:'GPU memory (%)',repairMinRamGiB:'Repair RAM (GiB)',fastMinRamGiB:'Fast RAM (GiB)',draftMinRamGiB:'Draft RAM (GiB)',trackingMinRamGiB:'Tracking RAM (GiB)',dualTrackingMinRamGiB:'Dual tracking RAM (GiB)',fastMinVramMiB:'Fast VRAM (MiB)',draftMinVramMiB:'Draft VRAM (MiB)',repairMinVramMiB:'Repair VRAM (MiB)'}
let tab,grant,available=false
const mode=()=>document.querySelector(':checked[name=mode]').value
function hint(){
 $('hint').textContent={instant:'Speech and narration. Skips sound effects.',fast:'Translates dialogue with the smaller model.',quality:'Uses visual review and the larger model.'}[mode()]
}
function view(settings){
 $('tools').hidden=settings;$('prefs').hidden=!settings
 $('reader').setAttribute('aria-pressed',!settings)
 $('settings').setAttribute('aria-pressed',settings)
}
function say(s){$('status').textContent=s}
const call=async msg=>{
 const r=await api.runtime.sendMessage(msg)
 if(r?.error)throw Error(r.error)
 return r
}
const act=fn=>async event=>{try{await fn(event)}catch(e){say(e.message)}}
const tell=(action,options)=>api.tabs.sendMessage(tab.id,{action,options})
function show(r){
 $('start').setAttribute('aria-checked',String(r.enabled))
 $('resume').hidden=!r.enabled||!r.resume
 if(r.resume)$('resume').textContent='Resume page '+r.resume
 $('original').disabled=!r.enabled
 $('original').textContent=r.original?'Show English':'Show original'
 grant=r.grant
 $('grant').hidden=!grant
 if(grant)$('grant').textContent='Allow images from '+grant
 if(r.enabled)say(r.status+' · '+r.ready+' translated / '+r.count+' detected'+(r.empty?' · '+r.empty+' without English':'')+(r.failed?' · '+r.failed+' failed':'')+(r.progressAhead?' · '+r.progressAhead:''))
}
function limits(){
 const values={}
 for(const k of Object.keys(labels)){
   const input=$(k)
   if(!input.checkValidity())throw Error('Check '+labels[k])
   if(input.value)values[k]=input.valueAsNumber
 }
 return values
}
function preferences(){
 return {background:$('background').checked,track:$('track').checked,ahead:$('ahead').checked,lettering:$('font').value,effects:$('effects').checked?'on':'off',limits:limits(),mode:mode()}
}
function save(){return api.storage.local.set({prefs:preferences()})}
const supportsLocal=!!api.runtime.getManifest().key
function localView(enabled){
 $('localRow').hidden=!supportsLocal
 $('local').checked=enabled
 $('remote').hidden=enabled
}
let reconnect
let generation=0
async function detectPhone(){
 const id=++generation
 clearTimeout(reconnect)
 say('Connecting to your laptop…')
 try{
   const {info}=await call({kind:'restorePhone'})
   if(id!==generation||!info)return
   $('badge').textContent='Paired'
   for(const [k,v] of Object.entries(info.limits||{}))if($(k))$(k).placeholder=v||'Auto'
   if(available)await tell('connected').catch(()=>{})
   say('Connected over WiFi.')
 }catch(e){
   if(id!==generation)return
   $('badge').textContent='Offline'
   say('Open Raphael Sensei on the same WiFi. If the address changed, pair again in Settings.')
   reconnect=setTimeout(detectPhone,4000)
 }
}
async function detectLocal(){
 clearTimeout(reconnect)
 if(!$('local').checked)return
 say('Looking for Raphael Sensei…')
 try{
   const info=await call({kind:'local'})
   if(!$('local').checked)return
   $('badge').textContent='Local'
   for(const [k,v] of Object.entries(info.limits))if($(k))$(k).placeholder=v||'Auto'
   view(false);say('Connected on this computer')
   if(available)await tell('connected')
 }catch(e){
   if(!$('local').checked)return
   say(e.message)
   reconnect=setTimeout(detectLocal,2000)
 }
}
$('local').onchange=act(async()=>{
 generation++
 await call({kind:'forgetPhone'})
 const enabled=$('local').checked
 clearTimeout(reconnect)
 if(available&&$('start').getAttribute('aria-checked')==='true')show(await tell('stop'))
 await api.storage.local.set({autoLocal:enabled})
 await api.storage.session.remove('config')
 $('link').value='';$('badge').textContent='Offline'
 localView(enabled)
 if(enabled)await detectLocal()
 else say('Paste a Phone link to connect.')
})
async function start(){
 if(!available)throw Error('Open a manga website first.')
 if(!$('series').value.trim())throw Error('Enter the series name.')
 if(!(await api.storage.session.get('config')).config){
   if((await api.storage.local.get('pairedPhone')).pairedPhone)await detectPhone()
   if(!(await api.storage.session.get('config')).config){view(true);throw Error('Connect your laptop first.')}
 }
 await save()
 show(await tell('start',{...preferences(),series:$('series').value.trim()}))
}
$('reader').onclick=()=>view(false)
$('settings').onclick=()=>view(true)
$('connect').onclick=act(async()=>{
 const link=$('link').value.trim()
 const url=new URL(link)
 if(url.protocol!=='http:'||!url.port||!/^#[-\w]{32}$/.test(url.hash)||! /^(10\.|127\.0\.0\.1$|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)||!/^\d+(\.\d+){3}$/.test(url.hostname))throw Error('Use the private Phone link.')
 if(!await api.permissions.request({origins:[url.protocol+'//'+url.hostname+'/*']}))throw Error('Allow access to the laptop.')
 generation++
 clearTimeout(reconnect)
 say('Connecting…')
 const info=await call({kind:'connect',link})
 $('link').value=''
 $('badge').textContent='Paired'
 for(const [k,v] of Object.entries(info.limits))if($(k))$(k).placeholder=v||'Auto'
 view(false);say('Connected to '+url.host)
})
$('grant').onclick=act(async()=>{
 if(await api.permissions.request({origins:[grant+'/*']}))await start()
})
$('start').onclick=act(async()=>{
 if($('start').getAttribute('aria-checked')==='true'){
   show(await tell('stop'))
   say('Original pages restored.')
 }else await start()
})
$('resume').onclick=act(async()=>show(await tell('resume')))
$('original').onclick=act(async()=>show(await tell('original')))
$('disconnect').onclick=act(async()=>{
 generation++
 clearTimeout(reconnect)
 await call({kind:'forgetPhone'})
 await api.storage.local.set({autoLocal:false})
 localView(false)
 await api.storage.session.remove('config')
 $('link').value='';$('badge').textContent='Offline'
 if(available)show(await tell('stop'))
 say('Disconnected.')
})
$('clear').onclick=act(async()=>{await call({kind:'clear'});say('Browser cache cleared.')})
for(const [k,v] of Object.entries(labels)){
 const label=document.createElement('label'),input=document.createElement('input')
 label.textContent=v
 Object.assign(input,{id:k,type:'number',step:1,min:k.endsWith('GiB')?2:1,max:k.endsWith('Percent')?100:k.endsWith('GiB')?256:131072,placeholder:'Auto'})
 label.append(input);$('limits').append(label)
}
document.addEventListener('change',act(async e=>{
 if(e.target.id==='local')return
 if(['track','background'].includes(e.target.id))return save()
 hint()
 if(e.target.id!=='link'&&$('start').getAttribute('aria-checked')==='true'){
   const series=$('series').value.trim()
   if(!series)throw Error('Enter the series name.')
   // Dispatch before yielding so closing the popup cannot lose the switch.
   const prefs=preferences()
   const [state]=await Promise.all([tell('start',{...prefs,series}),api.storage.local.set({prefs})])
   show(state)
 }else await save()
}))
act(async()=>{
 if(typeof activateDesktopUpdate==='function'&&await activateDesktopUpdate().catch(()=>false))return
 const {config}=await api.storage.session.get('config')
 let {prefs,autoLocal,pairedPhone}=await api.storage.local.get(['prefs','autoLocal','pairedPhone'])
 const local=supportsLocal&&!!autoLocal
 localView(local)
 if(local){
   view(true)
   void detectLocal()
 }else if(pairedPhone)void detectPhone()
 else if(config&&!config.local){$('badge').textContent='Paired';for(const [k,v] of Object.entries(config.limits||{}))if($(k))$(k).placeholder=v||'Auto'}
 else view(true)
 ;[tab]=await api.tabs.query({currentWindow:true,active:true})
 try{
   await api.scripting.executeScript({target:{tabId:tab.id},files:['reader.js']})
   const r=await tell('status')
   available=true
   prefs=r.options||prefs
   $('series').value=r.options?.series||r.title
   show(r)
   if(local&&$('badge').textContent==='Local')await tell('connected')
   setInterval(()=>{if(!$('tools').hidden)tell('status').then(show,()=>{})},750)
 }catch{say('Open a manga website to translate pages.')}
 if(prefs){
   $('background').checked=prefs.background!==false
   $('track').checked=prefs.track!==false
   $('ahead').checked=!!prefs.ahead
   $('font').value=prefs.lettering;$('effects').checked=prefs.effects==='on'
   for(const [k,v] of Object.entries(prefs.limits))$(k).value=v
   document.querySelector('[name=mode][value='+prefs.mode+']').checked=true
 }
 hint()
})()

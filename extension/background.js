'use strict'
const api=globalThis.browser||chrome
const sessions=new Map()
function retire(tab){
 const session=sessions.get(tab)
 sessions.delete(tab)
 admissions.delete(tab)
 if(session)for(const cancel of session.tickets)cancel()
}
function currentSession(tab){
 if(!sessions.has(tab))sessions.set(tab,{pending:new Map(),tickets:new Set()})
 return sessions.get(tab)
}
const db=new Promise((resolve,reject)=>{
 const req=indexedDB.open('raphael-pages',2)
 req.onupgradeneeded=()=>{
   if(req.result.objectStoreNames.contains('pages'))req.result.deleteObjectStore('pages')
   req.result.createObjectStore('pages').createIndex('age',['time','size'])
 }
 req.onsuccess=()=>resolve(req.result)
 req.onerror=()=>reject(req.error)
})
async function store(){return (await db).transaction('pages','readwrite').objectStore('pages')}
const result=req=>new Promise((resolve,reject)=>{
 req.onsuccess=()=>resolve(req.result)
 req.onerror=()=>reject(req.error)
})
// Pin the current chapter and its two successors in this tab only.
const chapters=new Map()
// A completed preview belongs to the same tab, image scope and translation
// settings. Incomplete chapters must always resume from the page cache.
const prepared=new Map()
const planKey=tab=>'reading:'+tab
async function selectChapter(tab,scopes){
 const keep=new Set(scopes)
 chapters.set(tab,keep)
 const done=prepared.get(tab)
 if(done){
   for(const scope of done.keys())if(!keep.has(scope))done.delete(scope)
   if(!done.size)prepared.delete(tab)
 }
 const pages=await store()
 const cursor=pages.openKeyCursor(IDBKeyRange.bound([tab],[tab,[]]))
 cursor.onsuccess=()=>{
   const p=cursor.result
   if(chapters.get(tab)!==keep)return
   if(!p){if(!keep.size)chapters.delete(tab);return}
   if(!keep.has(p.key[1]))pages.delete(p.key)
   p.continue()
 }
}
async function forget(tab){
 retire(tab)
 await Promise.all([selectChapter(tab,[]),api.storage.session.remove(planKey(tab))])
}
api.tabs.onRemoved.addListener(tab=>void forget(tab))
api.runtime.onStartup?.addListener(async()=>{
 // Session storage is gone after a browser restart. Never reuse an old tab id.
 const pages=await store()
 const cursor=pages.openKeyCursor()
 cursor.onsuccess=()=>{
   const p=cursor.result
   if(!p)return
   if(!chapters.has(p.key[0]))pages.delete(p.key)
   p.continue()
 }
})
async function remember(key,value){
 const pages=await store()
 if(!chapters.get(key[0])?.has(key[1]))return
 await result(pages.put(value,key))
}
async function scopeFor(origin,route){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(origin+'|'+route))
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
async function readPlan(tab){
 const key=planKey(tab)
 return (await api.storage.session.get(key))[key]
}
function settingsKey({series,mode,lettering,effects,limits}){
 return JSON.stringify([series,mode,lettering,effects,Object.entries(limits||{}).sort()])
}
async function configure(msg,sender,session){
 const tab=sender.tab.id,origin=new URL(sender.url||sender.tab.url).origin
 const previous=await readPlan(tab)
 const {prefs}=await api.storage.local.get('prefs')
 if(prefs&&msg.options)Object.assign(msg.options,{background:prefs.background!==false,track:prefs.track!==false})
 const routes=[msg.chapter||'']
 let visited=[]
 if(previous?.origin===origin&&previous.options.series===msg.options.series){
   const index=previous.routes.indexOf(routes[0])
   if(msg.options?.ahead&&index>=0)routes.push(...previous.routes.slice(index+1))
   else if(msg.options?.ahead&&msg.next===previous.routes[0])routes.push(...previous.routes.slice(0,2))
   visited=[...new Set([previous.routes[0],...previous.visited||[]])].slice(0,64)
 }
 const plan={origin,routes,options:msg.options,next:msg.next,visited}
 if(sessions.get(tab)!==session)return
 if(msg.options)await api.storage.session.set({[planKey(tab)]:plan})
 return pin(tab,session,plan)
}
async function pin(tab,session,plan){
 const scopes=await Promise.all(plan.routes.map(r=>scopeFor(plan.origin,r)))
 if(sessions.get(tab)!==session)return
 session.plan=plan
 session.scopes=scopes
 await selectChapter(tab,scopes)
}
async function extend(msg,sender){
 const tab=sender.tab.id,session=currentSession(tab)
 await session.ready
 const plan=session.plan||await readPlan(tab)
 if(plan?.paused||!plan?.options?.ahead||plan.routes[0]!==msg.chapter||sessions.get(tab)!==session)return {cancelled:true}
 const routes=[...new Set([msg.chapter,...msg.routes])].slice(0,3)
 if(routes.some(r=>new URL(r,plan.origin).origin!==plan.origin))throw Error('Different reader site.')
 // Rediscovery is incremental. Keep a previously verified suffix until
 // the reader identifies a different successor.
 if(routes.every((r,i)=>plan.routes[i]===r)){
   if(!session.plan)await pin(tab,session,plan)
 }else{
   const next={...plan,routes}
   await api.storage.session.set({[planKey(tab)]:next})
   await pin(tab,session,next)
 }
 if(sessions.get(tab)!==session)return {cancelled:true}
 const scope=session.scopes[routes.length-1]
 const config=(await api.storage.session.get('config')).config
 if(!config||sessions.get(tab)!==session)return {cancelled:true}
 const signature=JSON.stringify([settingsKey(plan.options),config.version])
 if(msg.complete){
   if(!prepared.has(tab))prepared.set(tab,new Map())
   prepared.get(tab).set(scope,{signature,next:msg.next})
 }else{
   const done=prepared.get(tab)?.get(scope)
   if(done?.signature===signature)return {ok:true,complete:true,next:done.next}
 }
 return {ok:true}
}
function routeOf(url){
 return url.pathname+url.search+(/^#(?:\/|!?chapter)/i.test(url.hash)?url.hash:'')
}
function sameSeries(origin,previous,current){
 const a=new URL(previous,origin),b=new URL(current,origin)
 if(a.origin!==origin||b.origin!==origin||!chapterNumber(a)||!chapterNumber(b))return false
 // Only a chapter number may change. Keep the series path and query intact.
 const stem=u=>{
   const path=u.pathname.replace(/((?:^|[/_.-])(?:chapter|ch)[/_.-]+)\d+(?:\.\d+)?(?:\.html?)?\/?$/i,'$1')
   if(path===u.pathname){
     u.searchParams.delete('chapter');u.searchParams.delete('ch')
     if(!u.search&&/^\/(read|reader|view|chapter)\/?$/i.test(path))return null
   }
   return path.length>1&&!(path.match(/^\/(?:chapter|ch)[/_.-]+$/i))?path+u.search:null
 }
 const left=stem(a)
 return !!left&&left===stem(b)
}
async function restore(tab,url){
 const plan=await readPlan(tab)
 if(!plan)return
 if(!url)return forget(tab)
 const u=new URL(url),route=routeOf(u)
 if(plan.origin!==u.origin||(!plan.routes.includes(route)&&route!==plan.next&&!plan.visited?.includes(route)&&!sameSeries(plan.origin,plan.routes[0],route)))return forget(tab)
 if(plan.paused)return
 const {prefs}=await api.storage.local.get('prefs')
 if(prefs)Object.assign(plan.options,{background:prefs.background!==false,track:prefs.track!==false})
 const status=await api.tabs.sendMessage(tab,{action:'status'}).catch(()=>null)
 if(status?.enabled)return
 await api.scripting.executeScript({target:{tabId:tab},files:['reader.js']})
 await api.tabs.sendMessage(tab,{action:'restore',route,options:plan.options})
}
api.tabs.onUpdated?.addListener((tab,change,info)=>{
 if(change.status==='complete')void restore(tab,info.url).catch(()=>{})
})
function endpoint(link){
 const u=new URL(link)
 if(u.protocol!=='http:'||!u.port||u.username||u.password||u.pathname!=='/'||u.search||
   !/^#[-\w]{32}$/.test(u.hash)||!/^(?:127\.0\.0\.1|(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$)/.test(u.hostname)||
   !/^\d+(\.\d+){3}$/.test(u.hostname))throw Error('Paste the complete Phone link from your computer.')
 return u
}
const localBase='http://127.0.0.1:47836'
// A remembered link is a pairing secret, never an HTTP credential.
// Check the laptop before deriving its temporary translation token.
let connecting,revision=0
async function phoneSession(link,save=false){
 const current=revision
 const u=new URL(link)
 if(u.pathname!=='/pair'||u.port!=='47837'||u.hostname==='127.0.0.1'||!/^#[a-f0-9]{32}$/.test(u.hash))throw Error('Use the extension link from Phone.')
 u.pathname='/'
 endpoint(u.href)
 const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
 const nonce=hex(crypto.getRandomValues(new Uint8Array(16)))
 const encoder=new TextEncoder()
 const key=await crypto.subtle.importKey('raw',encoder.encode(u.hash.slice(1)),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const sign=async label=>hex(await crypto.subtle.sign('HMAC',key,encoder.encode(label)))
 const response=await fetch(u.origin+'/api/overlay/pair?nonce='+nonce,{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(2500)})
 if(!response.ok)throw Error('Check Phone sharing on the laptop.')
 const {epoch,proof}=await response.json()
 if(typeof epoch!=='string'||!/^[-\w]{32}$/.test(epoch)||proof!==await sign('laptop:'+nonce+':'+epoch))throw Error('Laptop pairing changed. Copy a new extension link.')
 const sessionLink=u.origin+'/#'+(await sign('session:'+epoch)).slice(0,32)
 const {api:version,limits,version:appVersion,revisit}=await (await request(sessionLink,'/info')).json()
 if(version!==1)throw Error('Update the desktop app.')
 const config={link:sessionLink,phone:true,target:await scopeFor('phone',link),limits,version:appVersion,revisit}
 if(current!==revision)throw Error('Disconnected.')
 if(save)await api.storage.local.set({pairedPhone:link,autoLocal:false})
 if(current!==revision)throw Error('Disconnected.')
 await api.storage.session.set({config})
 for(const session of sessions.values())session.offline=false
 void syncReads().catch(()=>{})
 return {limits,version:appVersion}
}
async function reconnectPhone(){
 const id=revision
 const {pairedPhone}=await api.storage.local.get('pairedPhone')
 if(!pairedPhone||id!==revision)return null
 if(!connecting)connecting=phoneSession(pairedPhone).finally(()=>{if(id===revision)connecting=null})
 return connecting
}
async function disconnectPhone(){
 revision++
 connecting=null
 await api.storage.local.remove('pairedPhone')
 await api.storage.session.remove('config')
 await api.storage.local.remove('phoneReads')
}
async function localConfig(){
 try{
   const response=await fetch(localBase+'/api/overlay/connect',{method:'POST',credentials:'omit',
     redirect:'error',cache:'no-store',headers:{'X-Raphael-Reader':'1'},signal:AbortSignal.timeout(1800)})
   if(!response.ok)throw Error()
   const {key}=await response.json()
   const link=localBase+'/#'+key
   const info=await (await request(link,'/info')).json()
   if(info.api!==1)throw Error()
   const config={link,local:true,version:info.version,limits:info.limits,revisit:info.revisit}
   if(!(await api.storage.local.get('autoLocal')).autoLocal)throw Error('Disconnected.')
   await api.storage.session.set({config})
   void syncReads().catch(()=>{})
   for(const session of sessions.values())session.offline=false
   return info
 }catch{throw Error('Open Raphael Sensei 1.0.1 or later on this computer.')}
}
async function encryptedRequest(u,suffix,body,readAt){
 const encoder=new TextEncoder()
 const raw=Uint8Array.from(u.hash.slice(1).match(/../g),b=>parseInt(b,16))
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const id=Array.from(iv,b=>b.toString(16).padStart(2,'0')).join('')
 const data=await new Blob([JSON.stringify([suffix,body?'POST':'GET',readAt])+'\n',body??'']).arrayBuffer()
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('request')},key,data)
 const res=await fetch(u.origin+'/api/overlay/secure',{method:'POST',body:new Blob([iv,encrypted]),
   credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(24000)})
 if(!res.ok)throw Object.assign(Error('Check Phone sharing.'),{expired:res.status===401})
 const packet=new Uint8Array(await res.arrayBuffer())
 const clear=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:packet.subarray(0,12),
   additionalData:encoder.encode('reply:'+id)},key,packet.subarray(12)))
 const end=clear.indexOf(10)
 const [status,headers]=JSON.parse(new TextDecoder().decode(clear.subarray(0,end)))
 const response=new Response(clear.subarray(end+1),{status,headers})
 if(!response.ok)throw Error((await response.json()).error||'Check Phone sharing.')
 return response
}
async function request(link,suffix,body,readAt){
 const u=endpoint(link)
 if(u.port==='47837'&&/^#[a-f0-9]{32}$/.test(u.hash))return encryptedRequest(u,suffix,body,readAt)
 if(globalThis.browser&&u.hostname!=='127.0.0.1')throw Error('Use Auto connect in Phone on your laptop.')
 const r=await fetch(u.origin+'/api/overlay'+suffix,{method:body?'POST':'GET',body,
   headers:{...u.origin===localBase&&{'X-Raphael-Reader':'1'},...readAt&&{'X-Raphael-Read-At':String(readAt)},
     Authorization:'Bearer '+u.hash.slice(1)},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(24000)})
 if(!r.ok){
   if(r.status===401&&(u.origin===localBase||u.port==='47837'))throw Object.assign(Error('Desktop session expired. Check Phone sharing.'),{expired:true})
   throw Error((await r.json()).error||'Check Phone sharing.')
 }
 return r
}
async function encode(blob){
 const bytes=new Uint8Array(await blob.arrayBuffer())
 let binary=''
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768))
 return 'data:image/png;base64,'+btoa(binary)
}
async function chapterKey(msg,sender,session=currentSession(sender.tab.id)){
 const tab=sender.tab.id
 session.ready??=(async()=>{
   const plan=await readPlan(tab)
   if(plan)return pin(tab,session,plan)
   return configure(msg,sender,session)
 })()
 await session.ready
 const index=session.plan?.routes.indexOf(msg.chapter||'')??-1
 if(sessions.get(tab)!==session||index<0)throw Error('Reader changed.')
 return session.scopes[index]
}
// A smaller image can finish fetching first. Admit concurrent requests in
// reader order so the next page cannot become the previous page's context.
// Only serialize admission. Server inference and page downloads can overlap.
// A tab id alone can collide across paired devices. Keep a random reader
// id in session storage so it survives a background worker restart.
const readers=new Map()
function readerId(tab){
 if(!readers.has(tab)){
   const key='reader:'+tab
   const pending=api.storage.session.get(key).then(async data=>{
     if(data[key])return data[key]
     const id=crypto.randomUUID().replaceAll('-','')
     await api.storage.session.set({[key]:id})
     return id
   })
   readers.set(tab,pending)
 }
 return readers.get(tab)
}
api.tabs.onRemoved.addListener(tab=>{
 const pending=readers.get(tab)
 readers.delete(tab)
 Promise.resolve(pending).finally(()=>api.storage.session.remove('reader:'+tab))
})
let installation
async function archiveKey(sender,series){
 installation??=api.storage.local.get('contextId').then(async data=>{
   if(data.contextId)return data.contextId
   const contextId=crypto.randomUUID()
   await api.storage.local.set({contextId})
   return contextId
 })
 const key=[await installation,new URL(sender.tab.url||sender.url).origin,series.normalize('NFKC').trim().toLowerCase()]
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(key)))
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
const admissions=new Map()
async function translate(msg,sender){
 const tab=sender.tab.id
 const prior=admissions.get(tab)
 let release
 const ticket=new Promise(resolve=>{release=resolve})
 admissions.set(tab,ticket)
 const admitted=()=>{
   if(admissions.get(tab)===ticket)admissions.delete(tab)
   release()
 }
 try{return await submit(msg,sender,prior,admitted)}
 finally{await prior;admitted()}
}
async function submit(msg,sender,prior,admitted){
 const tab=sender.tab.id
 const session=currentSession(tab),{pending}=session
 const active=()=>sessions.get(tab)===session
 const scope=await chapterKey(msg,sender,session)
 const {config}=await api.storage.session.get('config')
 if(!config)throw Error('Pair again from the extension.')
 const {mode,series,lettering,limits}=msg.options
 const effects=mode==='instant'?'off':msg.options.effects
 const q=new URLSearchParams({mode,series,lettering,effects,chapter:scope,...limits,reader:await readerId(tab)})
 if(msg.chapter&&!sender.tab.incognito){
   q.set('archive',await archiveKey(sender,series))
   const url=new URL(msg.chapter,sender.url||sender.tab.url)
   const number=chapterNumber(url)
   if(/^\d+(?:\.\d+)?$/.test(number))q.set('ordinal',number)
 }
 if(admitted){
   q.set('ticket','1')
   if(Number.isSafeInteger(msg.position))q.set('position',msg.position)
 }
 let blob
 if(msg.src){
   const url=new URL(msg.src)
   if(!/^https?:$/.test(url.protocol)||!await api.permissions.contains({origins:[url.protocol+'//'+url.hostname+'/*']}))
     return {grant:url.protocol+"//"+url.hostname}
   const r=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(24000)})
   if(!r.ok||!/^image\/(png|jpe?g|webp)\b/.test(r.headers.get('Content-Type')))throw Error('This image host declined the page.')
   blob=await r.blob()
 }else{
   if(!/^data:image\/(png|jpeg|webp);base64,/.test(msg.data))throw Error('Unsupported image.')
   blob=await (await fetch(msg.data)).blob()
 }
 if(blob.size>16777216)throw Error('Page exceeds 16 MiB.')
 const sum=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
 const key=[tab,scope,JSON.stringify(['jmdict-v3-lettering2-reading12',api.runtime.getManifest().version,config.version,series,mode,lettering,effects,Array.from(new Uint8Array(sum))])]
 const token=JSON.stringify(key)
 const cached=await result((await store()).get(key))
 if(cached){
   if(msg.ahead)return {stored:true,cached:true,empty:cached.empty}
   if(q.has('archive')&&!session.touched){
     session.touched=true
     void request(config.link,'?touch='+q.get('archive'),new Blob([])).catch(()=>{})
   }
   if(cached.empty)return {empty:true,cached:true}
   // Existing entries hold data URLs. Store new images as compact binary blobs.
   const image=typeof cached.image==='string'?cached.image:await encode(cached.image)
   return {image,cached:true}
 }
 if(prior)await prior
 if(!active()||!chapters.get(tab)?.has(scope))throw Error('Chapter changed.')
 // A dropped request cannot become a hole in the middle of the dialogue.
 // Cache hits still work while the desktop reconnects.
 if(session.offline)return {offline:true}
 const offline=()=>{session.offline=true;return {offline:true}}
 if(pending.has(token))admitted?.()
 else{
   pending.set(token,(async()=>{
     let r
     try{r=await request(config.link,'?'+q,blob)}
     catch(e){
       if((config.local||config.phone)&&['TypeError','TimeoutError'].includes(e.name))return offline()
       if(config.phone&&e.expired)return offline()
       if(!config.local||!e.expired)throw e
       await localConfig()
       const current=(await api.storage.session.get('config')).config
       if(!current?.local)throw Error('Disconnected.')
       config.link=current.link
       r=await request(config.link,'?'+q,blob)
     }
     admitted?.()
     try{
       if(r.status===202){
         const {id}=await r.json()
         const cancel=()=>void request(config.link,'?cancel='+encodeURIComponent(id),new Blob([])).catch(()=>{})
         if(!active()){cancel();return {cancelled:true}}
         session.tickets.add(cancel)
         try{
           while(r.status===202&&active())r=await request(config.link,'?id='+encodeURIComponent(id))
         }finally{session.tickets.delete(cancel)}
       }
       if(!active())return {cancelled:true}
     }catch(e){
       if(config.local&&(e.expired||['TypeError','TimeoutError'].includes(e.name)))return offline()
       throw e
     }
     if(r.headers.get('content-type')==='application/json'){
       const data=await r.json()
       if(data.empty&&active()&&msg.chapter)await remember(key,{empty:true})
       return data
     }
     const output=await r.blob()
     if(active())await remember(key,{image:output})
     return {output,ms:Number(r.headers.get('X-Translation-Ms')),queued:Number(r.headers.get('X-Queue-Ms'))}
   })().finally(()=>pending.delete(token)))
 }
 const reply=await pending.get(token)
 if(!reply.output)return reply
 if(msg.ahead)return {stored:true}
 return {image:await encode(reply.output),ms:reply.ms,queued:reply.queued}
}
// A page may unload before the desktop acknowledges the last panel.
// Serialize writes across tabs. Keep manual pairing data in session storage.
function validRead({series,site,chapter}={}){
 return typeof series==='string'&&series.trim().length>0&&series.normalize('NFC').trim().length<=120&&
   !/[\x00-\x1f]/.test(series.trim())&&typeof site==='string'&&/^[a-z0-9.-]{1,253}$/i.test(site)&&
   typeof chapter==='string'&&chapterPattern.test(chapter)
}
// Only serialize browser storage. A slow laptop must never block saving
// the next chapter, even when the previous request is still in flight.
let readingWrites=Promise.resolve(),deliveries=Promise.resolve(),retryTimer,retryDelay=1500
function editReads(fn){
 const result=readingWrites.then(fn)
 readingWrites=result.catch(()=>{})
 return result
}
function retryDelivery(){
 if(retryTimer||typeof setTimeout!=='function')return
 retryTimer=setTimeout(()=>{
   retryTimer=null
   void syncReads().catch(()=>{})
 },retryDelay)
 retryDelay=Math.min(30000,retryDelay*2)
}
async function syncReads(entry,position){
 const readAt=Date.now()
 const batch=await editReads(async()=>{
   const {config}=await api.storage.session.get('config')
   const {prefs,autoLocal,pairedPhone}=await api.storage.local.get(['prefs','autoLocal','pairedPhone'])
   if(prefs?.track===false){
     await Promise.all([api.storage.session.remove('pendingReads'),api.storage.local.remove('pendingReads'),api.storage.local.remove('phoneReads')])
     return
   }
   const phone=config?config.phone:!!pairedPhone
   const local=config?config.local:autoLocal&&!phone
   if(!config&&!phone&&!local)return
   if(entry?.revisit&&config&&!config.revisit)return
   const target=phone&&pairedPhone?await scopeFor('phone',pairedPhone):local?'local':config?.target||config&&await scopeFor('paired',config.link)
   if(phone&&(!pairedPhone||config&&config.target!==target))return
   const storage=local||phone?api.storage.local:api.storage.session
   const key=phone?'phoneReads':'pendingReads'
   const {[key]:pending=[]}=await storage.get(key)
   const queue=pending.filter(r=>r.target===target&&validRead(r.entry)&&(!r.entry.revisit||!config||config.revisit))
   if(entry){
     if(!validRead(entry))return
     queue.push({target,entry,readAt})
   }
   if(entry||queue.length!==pending.length){
     if(queue.length)await storage.set({[key]:queue})
     else await storage.remove(key)
   }
   if(position)await api.storage.local.remove(position)
   return {storage,key,target,config,phone,local,count:queue.length}
 })
 if(!batch)return {ok:false}
 if(!batch.count)return {ok:true}
 const send=deliveries.then(async()=>{
   const {storage,key,target,config,phone,local}=batch
   if(!config){
     if(phone)void reconnectPhone().catch(retryDelivery)
     else if(local)void localConfig().catch(retryDelivery)
     return {ok:true,pending:true}
   }
   while(true){
     const first=await editReads(async()=>{
       const active=(await api.storage.session.get('config')).config
       if(active?.link!==config.link)return
       const row=(await storage.get(key))[key]?.[0]
       if(row?.target===target)return row
     })
     if(!first)return {ok:true}
     try{
       const reply=await request(config.link,'/read',JSON.stringify(first.entry),first.readAt)
       if(!(await reply.json()).ok)throw Error('Missing reading confirmation.')
     }catch(e){
       if(e.expired&&phone)void reconnectPhone().catch(retryDelivery)
       else if(e.expired&&local)void localConfig().catch(retryDelivery)
       else retryDelivery()
       return {ok:true,pending:true}
     }
     retryDelay=1500
     await editReads(async()=>{
       const queue=(await storage.get(key))[key]
       if(!queue?.length||JSON.stringify(queue[0])!==JSON.stringify(first))return
       if(queue.length===1)await storage.remove(key)
       else await storage.set({[key]:queue.slice(1)})
     })
   }
 })
 deliveries=send.catch(()=>{})
 return send
}
api.runtime.onStartup?.addListener(()=>{void syncReads().catch(()=>{})})
api.storage.onChanged?.addListener((changes,area)=>{
 if(area==='local'&&changes.prefs?.newValue?.track===false)void syncReads().catch(()=>{})
})
const chapterPattern=/^\d{1,9}(?:\.\d{1,8})?$/
function chapterNumber(url){
 const chapter=url.pathname.match(/(?:^|[/_.-])(?:chapter|ch)[/_.-]+(\d+(?:\.\d+)?)(?:\.html?)?\/?$/i)?.[1]??url.searchParams.get('chapter')??url.searchParams.get('ch')
 return chapterPattern.test(chapter)?chapter:null
}
async function positionKey(url,series){
 return 'position:'+await scopeFor(url.origin,JSON.stringify([series,chapterNumber(url),url.pathname]))
}
function readingPage(sender,chapter){
 // Firefox keeps the original document URL after a chapter menu changes
 // history. The top level tab has the current route.
 if(sender.tab.incognito||sender.frameId>0)return
 const url=new URL(sender.tab.url||sender.url)
 if(sender.url&&new URL(sender.url).origin!==url.origin)return
 if(routeOf(url)===chapter&&chapterNumber(url))return url
}
async function handle(msg,sender){
 if(sender.tab&&msg.kind==='bookmark'){
   const url=readingPage(sender,msg.chapter)
   if(!url||!msg.series)return {}
   const key=await positionKey(url,msg.series)
   const data=await api.storage.local.get(null)
   const old=Object.keys(data).filter(k=>k.startsWith('position:')&&k!==key)
     .sort((a,b)=>data[b].time-data[a].time).slice(99)
   if(old.length)await api.storage.local.remove(old)
   return {key,through:data[key]?.through}
 }
 if(sender.tab&&msg.kind==='read'){
   const url=readingPage(sender,msg.chapter)
   if(!url)return {ok:false}
   const chapter=chapterNumber(url)
   const plan=await readPlan(sender.tab.id)
   if(!plan||plan.paused||plan.origin!==url.origin||
      plan.routes[0]!==msg.chapter||!plan.options.series)return {ok:false}
   return syncReads({series:plan.options.series,chapter,site:url.hostname,...msg.revisit===true&&{revisit:true}},msg.revisit?null:await positionKey(url,plan.options.series))
 }
 if(sender.tab&&msg.kind==='leave'){await forget(sender.tab.id);return {ok:true}}
 if(sender.tab&&msg.kind==='ahead')return extend(msg,sender)
 if(sender.tab&&(msg.kind==='chapter'||msg.kind==='stop')){
   const tab=sender.tab.id
   if(msg.kind==='stop'){
     retire(tab)
     const plan=await readPlan(tab)
     if(plan&&plan.routes[0]===msg.chapter){
       await api.storage.session.set({[planKey(tab)]:{...plan,paused:true,routes:[msg.chapter],next:null}})
       await selectChapter(tab,[await scopeFor(plan.origin,msg.chapter)])
     }else await forget(tab)
   }else{
     // Navigation within the prepared window can promote an in-flight
     // preview to a visible page. Share that work until its result is saved.
     const plan=sessions.get(tab)?.plan
     if(!plan?.options?.ahead||!msg.options?.ahead||plan.origin!==new URL(sender.url||sender.tab.url).origin||
       !plan.routes.includes(msg.chapter)||settingsKey(plan.options)!==settingsKey(msg.options))retire(tab)
     const session=currentSession(tab)
     session.ready=configure(msg,sender,session)
     await session.ready
     void syncReads().catch(()=>{})
   }
   return {ok:true}
 }
 if(msg.kind==='reconnect'&&sender.tab){
   if(await reconnectPhone())return {connected:true}
   if(!(await api.storage.local.get('autoLocal')).autoLocal)return {connected:false}
   await localConfig()
   return {connected:true}
 }
 if(msg.kind==='page'&&sender.tab)return translate(msg,sender)
 if(sender.url!==api.runtime.getURL('popup.html'))throw Error('Open the extension.')
 if(msg.kind==='restorePhone')return {info:await reconnectPhone()}
 if(msg.kind==='forgetPhone'){await disconnectPhone();return {ok:true}}
 if(msg.kind==='local')return localConfig()
 if(msg.kind==='connect'){
   if(new URL(msg.link).pathname==='/pair'){
     revision++
     connecting=null
     return phoneSession(msg.link,true)
   }
   const info=await (await request(msg.link,'/info')).json()
   if(info.api!==1)throw Error('Update the desktop app.')
   await disconnectPhone()
   await api.storage.session.set({config:{link:msg.link,version:info.version,limits:info.limits,revisit:info.revisit}})
   void syncReads().catch(()=>{})
   return info
 }
 if(msg.kind==='clear'){prepared.clear();await result((await store()).clear());return {ok:true}}
}
api.runtime.onMessage.addListener((msg,sender,reply)=>{
 handle(msg,sender).then(reply,e=>reply({error:e.message}))
 return true
})

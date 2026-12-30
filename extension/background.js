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
// A page from a previous chapter can finish after navigation.
const chapters=new Map()
async function selectChapter(tab,scope){
 if(chapters.get(tab)===scope)return
 chapters.set(tab,scope)
 const pages=await store()
 const cursor=pages.openKeyCursor(IDBKeyRange.bound([tab],[tab,[]]))
 cursor.onsuccess=()=>{
   const p=cursor.result
   if(chapters.get(tab)!==scope)return
   if(!p){if(scope===null)chapters.delete(tab);return}
   if(p.key[1]!==scope)pages.delete(p.key)
   p.continue()
 }
}
api.tabs.onRemoved.addListener(tab=>{
 retire(tab)
 void selectChapter(tab,null)
})
async function remember(key,image){
 const pages=await store()
 if(chapters.get(key[0])!==key[1])return
 await result(pages.put({time:Date.now(),size:image.length,image},key))
 const cursor=pages.index('age').openKeyCursor(null,'prev')
 let size=0
 cursor.onsuccess=()=>{
   const p=cursor.result
   if(!p)return
   size+=p.key[1]
   if(size>96*1024**2)pages.delete(p.primaryKey)
   p.continue()
 }
}
function endpoint(link){
 const u=new URL(link)
 if(u.protocol!=='http:'||!u.port||u.username||u.password||u.pathname!=='/'||u.search||
   !/^#[-\w]{32}$/.test(u.hash)||!/^(?:127\.0\.0\.1|(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$)/.test(u.hostname)||
   !/^\d+(\.\d+){3}$/.test(u.hostname))throw Error('Paste the complete Phone link from your computer.')
 return u
}
const localBase='http://127.0.0.1:47836'
async function localConfig(){
 try{
   const response=await fetch(localBase+'/api/overlay/connect',{method:'POST',credentials:'omit',
     redirect:'error',cache:'no-store',headers:{'X-Raphael-Reader':'1'},signal:AbortSignal.timeout(1800)})
   if(!response.ok)throw Error()
   const {key}=await response.json()
   const link=localBase+'/#'+key
   const info=await (await request(link,'/info')).json()
   if(info.api!==1)throw Error()
   const config={link,local:true,version:info.version,limits:info.limits}
   if(!(await api.storage.local.get('autoLocal')).autoLocal)throw Error('Disconnected.')
   await api.storage.session.set({config})
   return info
 }catch{throw Error('Open Raphael Sensei 1.0.1 or later on this computer.')}
}
async function request(link,suffix,body){
 const u=endpoint(link)
 const r=await fetch(u.origin+'/api/overlay'+suffix,{method:body?'POST':'GET',body,
   headers:{...u.origin===localBase&&{'X-Raphael-Reader':'1'},Authorization:'Bearer '+u.hash.slice(1)},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(24000)})
 if(!r.ok){
   if(r.status===401&&u.origin===localBase)throw Object.assign(Error('Desktop session expired.'),{expired:true})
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
 const origin=new URL(sender.tab.url||sender.url).origin
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(origin+'|'+(msg.chapter||'')))
 const scope=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 if(sessions.get(tab)!==session)throw Error("Reader changed.")
 await selectChapter(tab,scope)
 return scope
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
   const number=msg.chapter.match(/(?:^|\/)(?:chapter|ch)[/_.-]+(\d+(?:\.\d+)?)(?=\/|[?#]|$)/i)
   if(number)q.set('ordinal',number[1])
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
   const r=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
   if(!r.ok||!/^image\/(png|jpe?g|webp)\b/.test(r.headers.get('Content-Type')))throw Error('This image host declined the page.')
   blob=await r.blob()
 }else{
   if(!/^data:image\/(png|jpeg|webp);base64,/.test(msg.data))throw Error('Unsupported image.')
   blob=await (await fetch(msg.data)).blob()
 }
 if(blob.size>16777216)throw Error('Page exceeds 16 MiB.')
 const sum=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
 const key=[tab,scope,JSON.stringify(['jmdict-v3-lettering2-reading5',api.runtime.getManifest().version,config.version,series,mode,lettering,effects,Array.from(new Uint8Array(sum))])]
 const token=JSON.stringify(key)
 const cached=await result((await store()).get(key))
 if(cached){
   if(q.has('archive'))void request(config.link,'?touch='+q.get('archive'),new Blob([])).catch(()=>{})
   return {image:cached.image,cached:true}
 }
 if(prior)await prior
 if(!active()||chapters.get(tab)!==scope)throw Error('Chapter changed.')
 if(pending.has(token))admitted?.()
 else{
   pending.set(token,(async()=>{
     let r
     try{r=await request(config.link,'?'+q,blob)}
     catch(e){
       if(config.local&&e.name==='TypeError')return {offline:true}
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
       if(config.local&&(e.expired||e.name==='TypeError'))return {offline:true}
       throw e
     }
     if(r.headers.get('content-type')==='application/json')return r.json()
     const image=await encode(await r.blob())
     if(active())await remember(key,image)
     return {image,ms:Number(r.headers.get('X-Translation-Ms')),queued:Number(r.headers.get('X-Queue-Ms'))}
   })().finally(()=>pending.delete(token)))
 }
 return pending.get(token)
}
async function handle(msg,sender){
 if(sender.tab&&(msg.kind==='chapter'||msg.kind==='stop')){
   retire(sender.tab.id)
   if(msg.kind==='chapter')await chapterKey(msg,sender)
   return {ok:true}
 }
 if(msg.kind==='reconnect'&&sender.tab){
   if(!(await api.storage.local.get('autoLocal')).autoLocal)return {connected:false}
   await localConfig()
   return {connected:true}
 }
 if(msg.kind==='page'&&sender.tab)return translate(msg,sender)
 if(sender.url!==api.runtime.getURL('popup.html'))throw Error('Open the extension.')
 if(msg.kind==='local')return localConfig()
 if(msg.kind==='connect'){
   const info=await (await request(msg.link,'/info')).json()
   if(info.api!==1)throw Error('Update the desktop app.')
   await api.storage.session.set({config:{link:msg.link,version:info.version,limits:info.limits}})
   return info
 }
 if(msg.kind==='clear'){await result((await store()).clear());return {ok:true}}
}
api.runtime.onMessage.addListener((msg,sender,reply)=>{
 handle(msg,sender).then(reply,e=>reply({error:e.message}))
 return true
})
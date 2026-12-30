'use strict'
const api=globalThis.browser||chrome
const pending=new Map()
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
async function request(link,suffix,body){
 const u=endpoint(link)
 const r=await fetch(u.origin+'/api/overlay'+suffix,{method:body?'POST':'GET',body,
   headers:{Authorization:'Bearer '+u.hash.slice(1)},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(24000)})
 if(!r.ok)throw Error((await r.json()).error||'Check Phone sharing.')
 return r
}
async function encode(blob){
 const bytes=new Uint8Array(await blob.arrayBuffer())
 let binary=''
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768))
 return 'data:image/png;base64,'+btoa(binary)
}
async function chapterKey(msg,sender){
 const tab=sender.tab.id
 const origin=new URL(sender.tab.url||sender.url).origin
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(origin+'|'+(msg.chapter||'')))
 const scope=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 await selectChapter(tab,scope)
 return scope
}
async function translate(msg,sender){
 const tab=sender.tab.id
 const scope=await chapterKey(msg,sender)
 const {config}=await api.storage.session.get('config')
 if(!config)throw Error('Pair again from the extension.')
 const {mode,series,lettering,limits}=msg.options
 const effects=mode==='instant'?'off':msg.options.effects
 const q=new URLSearchParams({mode,series,lettering,effects,chapter:scope,...limits})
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
 const key=[tab,scope,JSON.stringify([api.runtime.getManifest().version,config.version,series,mode,lettering,effects,Array.from(new Uint8Array(sum))])]
 const token=JSON.stringify(key)
 const cached=await result((await store()).get(key))
 if(cached)return {image:cached.image,cached:true}
 if(!pending.has(token)){
   pending.set(token,(async()=>{
     let r=await request(config.link,'?'+q,blob)
     while(r.status===202)r=await request(config.link,'?id='+(await r.json()).id)
     if(r.headers.get('content-type')==='application/json')return r.json()
     const image=await encode(await r.blob())
     await remember(key,image)
     return {image,ms:Number(r.headers.get('X-Translation-Ms'))}
   })().finally(()=>pending.delete(token)))
 }
 return pending.get(token)
}
async function handle(msg,sender){
 if(msg.kind==='chapter'&&sender.tab){await chapterKey(msg,sender);return {ok:true}}
 if(msg.kind==='page'&&sender.tab)return translate(msg,sender)
 if(sender.url!==api.runtime.getURL('popup.html'))throw Error('Open the extension.')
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
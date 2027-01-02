(()=>{
 if(globalThis.raphaelReader)return
 globalThis.raphaelReader=true
 const api=globalThis.browser||chrome
 const items=new Map()
 const paused=()=>document.hidden&&options?.background===false
 function visibility(){
   if(!options)return
   if(document.hidden){
     revisitStart=0
     if(began)visibleTime+=performance.now()-began
     began=0
     savePosition()
   }
   if(paused())return
   queued=false
   scan()
   pulse()
 }
 api.storage.onChanged.addListener((changes,area)=>{
   const prefs=changes.prefs?.newValue
   if(area!=='local'||!options||!prefs)return
   options.background=prefs.background!==false
   options.track=prefs.track!==false
   if(!options.track)resetReading()
   else if(!loaded)void loadPosition().catch(()=>{})
   visibility()
 })
 let options,epoch=0,running=0,original=false,observer,mutation,frame,queued=false,grant=''
 const key=node=>node.currentSrc||node.src||node.width+'x'+node.height
 let heartbeat,route,chapter,scrollFrame,reconnecting=false,checkAt=0
 const currentRoute=()=>location.pathname+location.search+(/^#(?:\/|!?chapter)/i.test(location.hash)?location.hash:'')
 // Pixel writes do not fire mutation or load events. Sample only nearby canvases.
 const sample=document.createElement('canvas')
 sample.width=48;sample.height=64
 const probe=sample.getContext('2d',{willReadFrequently:true})
 function pixels(node){
   if(node.localName!=='canvas')return 'image'
   try{
     probe.clearRect(0,0,48,64)
     probe.drawImage(node,0,0,48,64)
     const data=new Uint32Array(probe.getImageData(0,0,48,64).data.buffer)
     let hash=2166136261,distinct=false
     for(const v of data){
       if(v!==data[0])distinct=true
       hash=Math.imul(hash^v,16777619)
     }
     return distinct?String(hash):''
   }catch{sample.width=48;return 'protected'}
 }
 function release(item){
   item.host?.remove()
   item.badge?.remove()
   item.host=item.picture=item.badge=item.last=null
 }
 function progress(node,item){
   const r=node.getBoundingClientRect()
   const visible=!original&&(item.state==='working'||!grant&&!item.state&&item.near)&&r.bottom>0&&r.top<innerHeight
   if(!visible){item.badge?.remove();item.badge=null;return}
   if(!item.badge){
     const el=document.createElement('div')
     el.dataset.raphaelProgress=''
     el.setAttribute('role','status')
     el.setAttribute('aria-label','Translating page')
     el.style.cssText='all:initial;position:fixed;top:0;left:0;pointer-events:none;z-index:2147483601;width:32px;height:32px;background:white;border-radius:50%;box-shadow:0 1px 6px #0006;overflow:hidden'
     const icon=new Image(32,32)
     icon.src='data:image/png;base64,__RAPHAEL_PNG__'
     el.attachShadow({mode:'closed'}).append(icon)
     document.documentElement.append(el)
     if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
       icon.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{iterations:Infinity,duration:1600})
     item.badge=el
   }
   item.badge.style.transform='translate('+Math.max(8,r.left+10)+'px,'+Math.min(r.bottom-42,Math.max(10,r.top+10))+'px)'
 }
 function refresh(node,item){
   const stamp=pixels(node)
   if(stamp===item.stamp)return
   release(item)
   item.done=false;item.stamp=stamp;item.revision=(item.revision||0)+1
   item.state=stamp?'':'waiting'
   item.message=''
 }
 // A bookmark stores a contiguous reading position in page units. It is
 // independent of image cache eviction, zoom, window height and mode.
 let began=0,visibleTime=0,moved=false,reported=false,retryRead=0
 let revisitStart=0,revisitSent=false,readingId=0,advances=0
 let bookmark='',through=0,startedAt=0,resumeAt=0,savedAt=0,dirty=false,loaded=false
 function savePosition(){
   if(!dirty||!bookmark||reported||!options?.series||!moved)return
   dirty=false;savedAt=performance.now()
   const id=readingId
   api.storage.local.set({[bookmark]:{through,time:Date.now()}}).catch(()=>{if(id===readingId)dirty=true})
 }
 function resetReading(){
   readingId++;advances=0
   bookmark='';through=startedAt=resumeAt=savedAt=0;dirty=loaded=false
   began=visibleTime=retryRead=0;moved=reported=false
   revisitStart=0;revisitSent=false
 }
 async function loadPosition(){
   const id=readingId
   const response=await api.runtime.sendMessage({kind:'bookmark',chapter,series:options.series})
   if(id!==readingId||!options||options.track===false||!response?.key)return
   bookmark=response.key
   if(Number.isFinite(response.through)&&response.through>0)startedAt=resumeAt=through=response.through
   loaded=true
   observeReading()
 }
 function readingInput(e){
   if(!e.isTrusted||document.hidden||!options||options.track===false)return
   if(e.type==='keydown'&&!['PageDown','PageUp','ArrowDown','ArrowUp',' ','End','Home'].includes(e.key))return
   if(e.type==='pointerdown'&&e.clientX<document.documentElement.clientWidth)return
   moved=true
   if(!revisitStart)revisitStart=performance.now()
 }
 function pagesInOrder(){
   const pages=[]
   for(const node of items.keys()){
     if(!node.isConnected)continue
     const r=node.getBoundingClientRect()
     if(r.height&&r.width&&r.right>0&&r.left<innerWidth)pages.push({node,r})
   }
   return pages.sort((a,b)=>a.r.top-b.r.top||a.r.left-b.r.left)
 }
 function resumePage(){
   if(!resumeAt)return
   const pages=pagesInOrder(),i=Math.max(0,Math.ceil(resumeAt)-1)
   if(!pages[i])return
   const {node,r}=pages[i]
   node.scrollIntoView({block:'start',behavior:'instant'})
   window.scrollBy({top:Math.max(0,(resumeAt-i)*r.height-innerHeight*.65),behavior:'instant'})
   resumeAt=0
 }
 function observeReading(){
   if(!loaded||reported||!options||options.track===false||document.hidden||!items.size||currentRoute()!==route)return
   const pages=pagesInOrder(),count=pages.length
   if(!count)return
   const now=performance.now()
   if(!began)began=now
   const before=through
   for(let i=Math.floor(through);i<count;i++){
     const {r}=pages[i]
     const from=Math.max(0,-r.top/r.height)
     if(r.top>=innerHeight)break
     if(r.bottom<=0)continue
     const gap=i+from-through
     if(gap>.08&&(!moved||!through||gap>.65||gap*r.height>innerHeight*.85))break
     through=Math.max(through,i+(r.bottom<=innerHeight+2?1:(innerHeight-r.top)/r.height))
   }
   // A swipe can advance between two animation frames. Bridge a short
   // gap only from a known position, never across an unseen page.
   if(moved&&through>before)advances++
   if(moved&&through>startedAt&&through>before){dirty=true;resumeAt=0}
   if(moved&&through>startedAt&&savedAt===0)dirty=true
   if(dirty&&(!savedAt||now-savedAt>=600))savePosition()
   const last=pages.at(-1).r.bottom
   // Keep the bookmark until the reader actually finishes this chapter.
   if(!revisitSent&&now>=retryRead&&revisitStart&&now-revisitStart>=2000&&last>innerHeight+2&&
      pages.some(({r})=>Math.min(innerHeight,r.bottom)-Math.max(0,r.top)>=Math.min(160,r.height*.5))){
     revisitSent=true
     const id=readingId
     api.runtime.sendMessage({kind:'read',chapter,revisit:true}).then(r=>{
       if(!r?.ok&&id===readingId){revisitSent=false;revisitStart=0}
     }).catch(()=>{if(id===readingId){revisitSent=false;revisitStart=0}})
   }
   // Hand completion to the background worker while the reader is still
   // here. The next link can unload the page on the very next event.
   if(through!==count||!moved||last>innerHeight+2||last<0||now<retryRead||
      (advances<3&&visibleTime+now-began<2000))return
   if([...document.images].some(img=>{
     if(img.complete&&img.naturalWidth||img.closest(excluded))return false
     const rect=img.getBoundingClientRect()
     // Unloaded pages can collapse to the broken image icon. A sibling
     // of the other pages must resolve before we can call the chapter read.
     return inReaderColumn(img,rect)&&(rect.height>=165||!rect.height||
       pages.some(({node})=>node.parentElement===img.parentElement))
   }))return
   const id=readingId
   reported=true
   api.runtime.sendMessage({kind:'read',chapter}).then(r=>{
     if(!r?.ok)throw Error()
     if(id===readingId){dirty=false;resumeAt=0}
   }).catch(()=>{if(id===readingId){reported=false;retryRead=performance.now()+1500}})
 }

 const inputs=['wheel','touchmove','keydown','pointerdown']
 function pulse(){
   if(!options||paused())return
   if(currentRoute()!==route){changeChapter();return}

   if(!document.hidden)observeReading()
   if(!reconnecting&&performance.now()>=checkAt&&(aheadOffline||[...items.values()].some(i=>i.state==='offline'))){
     reconnecting=true
     const turn=epoch
     api.runtime.sendMessage({kind:'reconnect'}).then(r=>{
       if(turn===epoch&&r?.connected)resume()
     }).catch(()=>{}).finally(()=>{reconnecting=false;checkAt=performance.now()+1500})
   }
   for(const [node,item] of items)if((item.near||item.state==='waiting')&&node.isConnected&&node.localName==='canvas')refresh(node,item)
   update();void pump()
 }
 function scroll(){
   update()
   if(!scrollFrame)scrollFrame=requestAnimationFrame(()=>{
     scrollFrame=0
     if(!options)return
     observeReading()
     for(const [node,item] of items){
       if(!item.near||item.state!=='waiting')continue
       const r=node.getBoundingClientRect()
       if(r.top<innerHeight&&r.bottom>0)refresh(node,item)
     }
     void pump()
   })
 }
 function visibleStatus(){
   if(grant)return 'Waiting for image access.'
   let current,best=0
   for(const [node,item] of items){
     if(!item.near)continue
     const r=node.getBoundingClientRect(),area=Math.min(innerHeight,r.bottom)-Math.max(0,r.top)
     if(area>best){best=area;current=item}
   }
   if(!current)return 'Looking for pages…'
   if(current.state==='waiting')return 'Waiting for artwork…'
   if(current.state==='working')return 'Translating…'
   return current.message||'Queued'
 }
 function inReaderColumn(node,rect){
   return rect.width>=Math.min(260,innerWidth*.58)&&rect.right>0&&rect.left<innerWidth&&getComputedStyle(node).visibility==='visible'
 }
 function candidate(node){
   if(node.localName==='img'&&(!node.complete||!node.naturalWidth))return false
   if(node.closest('nav,aside,header,footer,[role="banner"],[role="advertisement"],[hidden]'))return false
   const w=node.naturalWidth||node.width,h=node.naturalHeight||node.height
   const rect=node.getBoundingClientRect()
   return w>=280&&h>=300&&h/w>=.55&&rect.height>=165&&inReaderColumn(node,rect)
 }
 function position(node,item){
   const el=item.host
   if(!el)return
   // Keep the two layers in the same scrolling and clipping hierarchy.
   // Fixed viewport coordinates lag behind compositor scrolling by a frame.
   const parent=node.parentElement
   if(!parent)return
   if(el.parentElement!==parent)parent.append(el)
   const s=getComputedStyle(node)
   const pad=k=>parseFloat(s['padding'+k])+parseFloat(s['border'+k+'Width'])
   const x=pad('Left'),y=pad('Top')
   const bordered=s.boxSizing==='border-box'
   const w=parseFloat(s.width)-(bordered?x+pad('Right'):0)
   const h=parseFloat(s.height)-(bordered?y+pad('Bottom'):0)
   const visible=!original&&w>0&&h>0&&s.display!=='none'&&s.visibility==='visible'&&s.opacity!=='0'&&node.getClientRects().length>0
   if(el.hidden===visible)el.hidden=!visible
   if(!visible){
     if(el.style.display!=='none')el.style.setProperty('display','none','important')
     item.last=null
     return
   }
   const fixed=s.position==='fixed'
   const left=fixed?node.getBoundingClientRect().left:node.offsetLeft
   const top=fixed?node.getBoundingClientRect().top:node.offsetTop
   const style='all:initial!important;position:'+(fixed?'fixed':'absolute')+'!important;pointer-events:none!important;z-index:'+(s.zIndex==='auto'?1:s.zIndex)+'!important;display:block!important;overflow:hidden!important;left:'+(left+x)+'px!important;top:'+(top+y)+'px!important;transform:'+s.transform+'!important;transform-origin:'+s.transformOrigin+'!important;width:'+w+'px!important;height:'+h+'px!important;border-radius:'+s.borderRadius+'!important'
   if(style!==item.last){
     el.style.cssText=style
     item.last=style
   }
   item.picture.style.objectFit=s.objectFit
   item.picture.style.objectPosition=s.objectPosition
 }
 function align(){
   frame=0
   for(const [node,item] of items){
     if(!node.isConnected||item.src!==key(node)){remove(node,item);scan();continue}
     if(item.badge||item.state==='working'||item.near&&!item.state)progress(node,item)
     if(item.host&&(item.near||item.last==null||item.showOriginal!==original)){
       position(node,item)
       item.showOriginal=original
     }
   }
 }
 function update(){if(options&&!frame)frame=requestAnimationFrame(align)}
 function remove(node,item){
   observer?.unobserve(node)
   release(item)
   items.delete(node)
 }
 function scan(){
   if(queued||paused())return
   queued=true
   const schedule=document.hidden?queueMicrotask:requestAnimationFrame
   schedule(()=>{
     queued=false
     if(!options||paused())return
     if(currentRoute()!==route){changeChapter();return}
     for(const [node,item] of items)if(!node.isConnected||key(node)!==item.src)remove(node,item)
     for(const node of document.querySelectorAll('img,canvas')){
       if(node.localName==='img')eager(node)
       if(items.has(node)||!candidate(node))continue
       const item={src:key(node)}
       items.set(node,item)
       refresh(node,item)
       observer.observe(node)
     }
     if(options.ahead&&!linkedNext&&location.origin){
       linkedNext=nextRoute(document,chapter)
       if(linkedNext){preview=null;progressAhead=''}
     }
     update()
     if(document.hidden)void pump()
     else observeReading()
   })
 }
 async function page(node){
   const w=node.naturalWidth||node.width,h=node.naturalHeight||node.height
   if(w*h>28000000||Math.max(w,h)>15500)throw Error('Split this long image before translating.')
   if(node.localName==='img'&&!node.crossOrigin&&/^https?:/.test(key(node))&&new URL(key(node)).origin!==location.origin)return {src:key(node)}
   const c=document.createElement('canvas')
   c.width=w;c.height=h
   c.getContext('2d').drawImage(node,0,0)
   try{
     const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'))
     if(!blob||blob.size>16777216)throw Error('Page exceeds 16 MiB.')
     return {data:await new Promise((resolve,reject)=>{
       const reader=new FileReader()
       reader.onload=()=>resolve(reader.result)
       reader.onerror=()=>reject(Error('Could not read the page.'))
       reader.readAsDataURL(blob)
     })}
   }catch(e){
     if(e.name==='SecurityError'&&/^https?:/.test(key(node)))return {src:key(node)}
     throw e
   }
 }
 const excluded='nav,aside,header,footer,[role="banner"],[role="advertisement"],[hidden]'
 const lazySource=node=>['data-src','data-lazy-src','data-original','data-url'].map(k=>node.getAttribute(k)).find(Boolean)
 function eager(node){
   if(node.closest(excluded))return
   const lazy=lazySource(node)
   if(!lazy&&node.loading!=='lazy'&&!node.hasAttribute('data-srcset'))return
   if(!lazy&&node.width&&node.width<180&&node.getBoundingClientRect().width<180)return
   if(lazy&&(!node.getAttribute('src')||node.src.startsWith('data:')||node.complete&&node.naturalWidth<180||node.classList.contains('lazyload'))){
     try{
       const u=new URL(lazy,document.baseURI)
       if(/^https?:$/.test(u.protocol)&&node.src!==u.href)node.src=u.href
     }catch{}
   }
   if(!node.srcset&&node.dataset.srcset)node.srcset=node.dataset.srcset
   if(node.loading==='lazy')node.loading='eager'
 }
 function identify(u){
   const m=u.pathname.match(/^(.*(?:^|[/_.-])(?:chapter|ch)[/_.-]+)(\d+(?:\.\d+)?)(?:\.html?)?\/?$/i)
   if(m)return [m[1],Number(m[2])]
   for(const k of ['chapter','ch']){
     const value=u.searchParams.get(k)
     if(value&&/^\d+(?:\.\d+)?$/.test(value)){
       const rest=new URLSearchParams(u.search)
       rest.delete(k)
       return [u.pathname+'?'+rest,Number(value)]
     }
   }
 }
 // Require a link from the reader. Never invent chapter numbers or cross sites.
 function nextRoute(doc,base){
   const here=new URL(base,location.origin)
   const current=identify(here)
   let best,rank=Infinity
   for(const a of doc.querySelectorAll('a[href],link[rel~="next"],option[value]')){
     const href=a.getAttribute('href')||a.getAttribute('value')
     if(!href||href.startsWith('#'))continue
     let u
     try{u=new URL(href,here)}catch{continue}
     if(u.origin!==here.origin||u.username||u.password||u.href===here.href)continue
     const dest=identify(u)
     const explicit=/\bnext\b/i.test(a.getAttribute('rel')||'')||/next\s*chapter|次の話/i.test((a.getAttribute('aria-label')||'')+' '+a.textContent)
     if(current){
       if(!dest||current[0]!==dest[0]||dest[1]<=current[1]||dest[1]>=rank)continue
       rank=dest[1]
     }else{
       if(!explicit||u.pathname.split('/').slice(0,-1).join('/')!==here.pathname.split('/').slice(0,-1).join('/'))continue
       rank=0
     }
     best=u.pathname+u.search
   }
   return best
 }
 let preview,progressAhead='',aheadOffline=false
 let retryTimer,retries=0
 function retryNow(){
   clearTimeout(retryTimer)
   if(!options?.ahead||!retries)return
   preview?.abort()
   preview=null
   void pump()
 }
 async function prepareNext(turn){
   const controller=preview
   const active=()=>turn===epoch&&currentRoute()===route&&preview===controller&&!controller.signal.aborted
   const retry=message=>{
     progressAhead=message
     if(retries>=3)return
     progressAhead+=' · retrying'
     retryTimer=setTimeout(retryNow,1000*2**retries++)
   }
   const routes=[]
   let next=nextRoute(document,chapter)
   if(!next){progressAhead='No next chapter link found';return}
   try{
     while(next&&routes.length<2&&!routes.includes(next)&&next!==chapter&&active()){
       if(paused()){preview=null;return}
       routes.push(next)
       const ack=await api.runtime.sendMessage({kind:'ahead',chapter,routes})
       if(!active()||!ack?.ok)return
       if(ack.complete){
         next=ack.next
         progressAhead=routes.length===2?'2 chapters processed ahead':'1 chapter processed ahead'
         continue
       }
       const url=new URL(next,location.origin)
       const response=await fetch(url,{mode:'same-origin',credentials:'same-origin',redirect:'error',signal:preview.signal})
       if(!response.ok&&response.status<500&&response.status!==408){progressAhead='Chapter unavailable ('+response.status+')';return}
       if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))throw Error()
       // Inspect chapter metadata in a separate document. Never insert its nodes into the reader.
       const doc=new DOMParser().parseFromString(await response.text(),'text/html')
       if(!active())return
       const sources=new Map()
       for(const el of doc.querySelectorAll('img')){
         if(el.closest(excluded))continue
         const w=Number(el.getAttribute('width')),h=Number(el.getAttribute('height'))
         if(w&&w<280||h&&h<300||w&&h&&h/w<.55)continue
         const variants=el.getAttribute('data-srcset')||el.getAttribute('srcset')
         const src=lazySource(el)||variants?.split(',').pop().trim().split(/\s+/)[0]||el.getAttribute('src')
         if(!src)continue
         try{
           const u=new URL(src,url)
           if(/^https?:$/.test(u.protocol))sources.set(u.href,{w,h})
         }catch{}
       }
       if(!sources.size)throw Error()
       let completed=0,failed=0,index=0,suspended=false
       const pending=[]
       const process=async(payload,position)=>{
           const reply=await api.runtime.sendMessage({kind:'page',chapter:next,ahead:true,options,position,...payload})
           if(!active())return
           if(reply.grant){grant=reply.grant;progressAhead='Allow the image host to continue';return}
           if(reply.offline){aheadOffline=true;progressAhead='Desktop offline';return}
           if(reply.stored||reply.empty)completed++
           else failed++
       }
       // Overlap downloads in the worker, which admits requests in reader order.
       for(const [src,{w,h}] of sources){
         if(pending.length>=3)await pending.shift()
         if(!active()||grant||aheadOffline)break
         if(paused()){suspended=true;break}
         progressAhead='Chapter +'+routes.length+' · '+completed+' / '+sources.size+' processed'
         try{
           let payload
           if(w&&h&&new URL(src).origin!==location.origin){
             // The background worker can fetch an approved CDN directly.
             // Avoid decoding a second copy into an unreadable canvas.
             payload={src}
           }else{
             const image=new Image()
             image.referrerPolicy='no-referrer'
             image.src=src
             await image.decode()
             if(!active())return
             if(image.naturalWidth<280||image.naturalHeight<300||image.naturalHeight/image.naturalWidth<.55)continue
             payload=await page(image)
           }
           if(!active())return
           if(grant||aheadOffline)break
           if(paused()){suspended=true;break}
           pending.push(process(payload,index++).catch(()=>{failed++}))
         }catch{failed++}
       }
       await Promise.all(pending)
       if(!active()||grant||aheadOffline)return
       if(suspended){
         preview=null
         if(!paused())void pump()
         return
       }
       if(failed||!completed){retry('Ahead '+routes.length+' incomplete');return}
       next=nextRoute(doc,next)
       const saved=await api.runtime.sendMessage({kind:'ahead',chapter,routes,complete:true,next})
       if(!active()||!saved?.ok)return
       progressAhead=routes.length+' chapter'+(routes.length===1?'':'s')+' processed ahead'
     }
     retries=0
   }catch{if(active())retry('Could not load the next chapter')}
 }
 function scheduleAhead(){
   if(!options?.ahead||preview||!items.size||running||grant)return
   for(const item of items.values())if(!item.state||['working','offline'].includes(item.state))return
   for(const img of document.images)if(!img.complete&&img.src&&!img.closest(excluded)&&img.width>=280)return
   preview=new AbortController()
   void prepareNext(epoch)
 }
 // Only speculate past the viewport when the visible reader image has
 // loaded and entered the queue. Lazy downloads can finish out of order.
 function aheadOfVisiblePage(node){
   if(node.localName!=='img')return false
   const target=node.getBoundingClientRect()
   if(target.top<innerHeight)return false
   for(const image of document.images){
     if(image===node||!image.src||items.get(image)?.state)continue
     const r=image.getBoundingClientRect()
     if(r.bottom<=0||r.top>=target.top||r.height<165||Math.abs(r.left-target.left)>2||Math.abs(r.width-target.width)>2)continue
     if(image.complete){
       if(candidate(image))return true
     }else if(!image.closest('nav,aside,header,footer,[role="banner"],[role="advertisement"],[hidden]')&&getComputedStyle(image).visibility==='visible')return true
   }
   return false
 }
 let capturing=false
 async function pump(){
   if(!options||capturing||grant||paused())return
   // Let Fast prepare the next image while the current one translates.
   // The background script admits pages in order.
   // Keep up to five Quality pages queued behind the current page.
   // Each new group prepares the draft and visual models again.
   const capacity=(options.mode==='quality'?4:3)+(globalThis.navigator?.deviceMemory>=8?2:0)
   if(running>capacity)return
   const next=[...items].filter(([node,v])=>{
     if(v.state)return false
     // A visible revisit can read IndexedDB while inference is busy.
     if(running<capacity)return true
     const r=node.getBoundingClientRect()
     return v.done&&r.top<innerHeight&&r.bottom>0
   }).sort(([a],[b])=>{
     const score=n=>{const r=n.getBoundingClientRect();return r.bottom<=0?innerHeight-r.bottom:Math.max(0,r.top)}
     return score(a)-score(b)
   })[0]
   if(!next){scheduleAhead();return}
   if(aheadOfVisiblePage(next[0]))return
   const [node,item]=next,turn=epoch,t=performance.now()
   const revision=item.revision
   function valid(){
     if(turn!==epoch||items.get(node)!==item||key(node)!==item.src||currentRoute()!==route)return false
     if(node.localName==='canvas')refresh(node,item)
     return item.revision===revision
   }
   running++;item.state='working';progress(node,item)
   try{
     capturing=true
     let payload
     try{payload=await page(node)}finally{if(turn===epoch)capturing=false}
     if(!valid())return
     const position=Math.round(node.getBoundingClientRect().top+window.scrollY)
     const request=api.runtime.sendMessage({kind:'page',options,chapter,position,...payload})
     void pump()
     const reply=await request
     if(!valid())return
     if(reply.offline){item.state='offline';item.message='Waiting for Raphael Sensei…';return}
     if(reply.grant){grant=reply.grant;item.state='permission';return}
     if(reply.empty){item.state='empty';item.message='No Japanese text translated.';return}
     if(reply.error)throw Error(reply.error)
     const pic=new Image()
     pic.src=reply.image
     await pic.decode()
     if(!valid())return
     const host=document.createElement('div')
     host.dataset.raphaelOverlay=''
     host.setAttribute('aria-hidden','true')
     // Keep the decoded image tied to this page until its source changes.
     // Browsers can evict decoded image pixels under memory pressure.
     pic.style.cssText='display:block;width:100%;height:100%'
     host.attachShadow({mode:'closed'}).append(pic)
     item.host=host;item.picture=pic;item.state='ready'
     host.style.cssText="position:absolute;display:none"
     align()
     const elapsed=performance.now()-t
     const duration=elapsed<1000?Math.round(elapsed)+' ms':(elapsed/1000).toFixed(1)+' s'
     item.done=true
     item.message=(reply.cached?'Visible page from cache in ':'Visible page translated in ')+duration
     if(reply.queued>=1000)item.message+=' (includes '+(reply.queued/1000).toFixed(1)+' s queued)'
   }catch(e){if(valid()){item.state='error';item.message=e.message}}
   finally{if(turn===epoch){running--;update();void pump()}}
 }
 function stop(keepReading=false){
   if(!keepReading)savePosition()
   window.removeEventListener('pagehide',savePosition)
   options=null;epoch++;running=0;capturing=false;original=false;grant=''
   preview?.abort();preview=null;aheadOffline=false;progressAhead=''
   if(retryTimer)clearTimeout(retryTimer)
   retryTimer=null;retries=0
   window.removeEventListener('online',retryNow)
   clearInterval(heartbeat)
   for(const type of inputs)window.removeEventListener(type,readingInput,true)
   document.removeEventListener('visibilitychange',visibility)
   if(!keepReading)resetReading()
   cancelAnimationFrame(scrollFrame);scrollFrame=0
   mutation?.disconnect();observer?.disconnect()
   for(const [node,item] of items)remove(node,item)
   window.removeEventListener('scroll',scroll,true)
   window.removeEventListener('resize',scan)
   document.removeEventListener('load',scan,true)
   document.removeEventListener('keydown',toggle)
 }
 function toggle(e){
   if(e.altKey&&e.code==='KeyR'&&!e.repeat){original=!original;update()}
 }
 function seriesTitle(){
   let title=(document.querySelector('meta[property="og:title"]')?.content||document.title)
     .replace(/\s*[-|:–]?\s*(?:chapter|ch\.?|第)\s*\d.*$/i,'').replace(/\s+[-|:]\s*raw\s*$/i,'').trim().slice(0,120)
   if(!title){
     const parts=location.pathname.split('/').filter(Boolean)
     const index=parts.findIndex(p=>/^(chapter|ch)(?:[-_.]?[0-9].*)?$/i.test(p))
     if(index>0)title=parts[index-1].replace(/[-_]+/g,' ').trim().slice(0,120)
   }
   return title
 }
 let detectedTitle,linkedNext
 function changeChapter(){
   if(location.origin&&currentRoute()!==linkedNext){
     const old=identify(new URL(route,location.origin))
     const next=identify(new URL(currentRoute(),location.origin))
     if(!old||old[0]!==next?.[0]){
       stop()
       void api.runtime.sendMessage({kind:'leave'}).catch(()=>{})
       return
     }
   }
   const title=seriesTitle()
   const series=title&&title!==detectedTitle?title:options.series
   start({...options,series})
 }
 function start(config){
   detectedTitle=seriesTitle()
   const keepReading=!!options&&loaded&&options.track!==false&&config.track!==false&&
     currentRoute()===route&&options.series===config.series
   stop(keepReading);options=config
   route=currentRoute()
   chapter=route
   linkedNext=location.origin?nextRoute(document,chapter):undefined
   api.runtime.sendMessage({kind:"chapter",chapter,options,next:linkedNext}).catch(()=>{})
   window.addEventListener('online',retryNow)
   for(const type of inputs)window.addEventListener(type,readingInput,{capture:true,passive:true})
   document.addEventListener('visibilitychange',visibility)
   window.addEventListener('pagehide',savePosition)
   if(!keepReading&&options.track!==false)void loadPosition().catch(()=>{})
   heartbeat=setInterval(pulse,450)
   const generation=epoch
   observer=new IntersectionObserver(entries=>{
     if(generation!==epoch)return
     for(const e of entries){
       const item=items.get(e.target)
       if(!item)continue
       item.near=e.isIntersecting
       if(item.near)refresh(e.target,item)
     }
     update();void pump()
   },{rootMargin:config.mode==='quality'?'100% 0px 450% 0px':
     config.mode==='instant'?'100% 0px 375% 0px':'100% 0px 110% 0px'})
   mutation=new MutationObserver(scan)
   mutation.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset','data-src','data-srcset','data-lazy-src','data-original','loading','class','width','height','hidden']})
   window.addEventListener('scroll',scroll,true)
   window.addEventListener('resize',scan)
   document.addEventListener('load',scan,true)
   document.addEventListener('keydown',toggle)
   scan()
 }
 function resume(){
   if(aheadOffline){aheadOffline=false;preview=null}
   for(const item of items.values())if(item.state==='offline'){item.state='';item.message=''}
   void pump()
 }
 api.runtime.onMessage.addListener((m,_,reply)=>{
   if(m.action==='connected'&&options)resume()
   if(m.action==='restore'&&!options&&currentRoute()===m.route)start(m.options)
   if(m.action==='start')start(m.options)
   if(m.action==='stop'){stop();api.runtime.sendMessage({kind:'stop',chapter}).catch(()=>{})}
   if(m.action==='resume')resumePage()
   if(m.action==='original'){original=!original;update()}
   const title=seriesTitle()
   const pages=[...items.values()]
   const empty=pages.filter(i=>i.state==='empty').length
   const failed=pages.filter(i=>i.state==='error').length
   reply({resume:resumeAt?Math.ceil(resumeAt):0,empty,failed,enabled:!!options,original,status:visibleStatus(),progressAhead,grant,ready:[...items.values()].filter(i=>i.done).length,count:items.size,title,options})
 })
})()

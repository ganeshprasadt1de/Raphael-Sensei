(()=>{
 if(globalThis.raphaelReader)return
 globalThis.raphaelReader=true
 const api=globalThis.browser||chrome
 const items=new Map()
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
   item.host=item.canvas=item.badge=null
 }
 function progress(node,item){
   const r=node.getBoundingClientRect()
   const visible=!original&&(item.state==='working'||!item.state&&item.near)&&r.bottom>0&&r.top<innerHeight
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
 function pulse(){
   if(!options||document.hidden)return
   if(currentRoute()!==route){changeChapter();return}
   if(!reconnecting&&performance.now()>=checkAt&&[...items.values()].some(i=>i.near&&i.state==='offline')){
     reconnecting=true
     const turn=epoch
     api.runtime.sendMessage({kind:'reconnect'}).then(r=>{
       if(turn===epoch&&r?.connected)resume()
     }).catch(()=>{}).finally(()=>{reconnecting=false;checkAt=performance.now()+1500})
   }
   for(const [node,item] of items)if(item.near&&node.isConnected&&node.localName==='canvas')refresh(node,item)
   update();void pump()
 }
 function scroll(){
   update()
   if(!scrollFrame)scrollFrame=requestAnimationFrame(()=>{
     scrollFrame=0
     if(!options)return
     for(const [node,item] of items){
       if(!item.near||item.state!=='waiting')continue
       const r=node.getBoundingClientRect()
       if(r.top<innerHeight&&r.bottom>0)refresh(node,item)
     }
     void pump()
   })
 }
 function visibleStatus(){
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
 function candidate(node){
   if(node.localName==='img'&&(!node.complete||!node.naturalWidth))return false
   if(node.closest('nav,aside,header,footer,[role="banner"],[role="advertisement"],[hidden]'))return false
   const w=node.naturalWidth||node.width,h=node.naturalHeight||node.height
   const rect=node.getBoundingClientRect()
   return w>=280&&h>=300&&h/w>=.55&&rect.width>=Math.min(260,innerWidth*.58)&&rect.height>=165&&
     rect.right>0&&rect.left<innerWidth&&getComputedStyle(node).visibility==='visible'
 }
 function position(node,item){
   const el=item.host
   if(!el)return
   const rect=node.getBoundingClientRect()
   const visible=!original&&rect.bottom>0&&rect.top<innerHeight&&candidate(node)
   el.hidden=!visible
   if(!visible)return
   const s=getComputedStyle(node)
   const pad=k=>parseFloat(s['padding'+k])+parseFloat(s['border'+k+'Width'])
   const x=pad('Left'),y=pad('Top')
   const style='position:fixed!important;pointer-events:none!important;z-index:2147483600!important;display:block!important;overflow:hidden!important;margin:0!important;padding:0!important;border:none!important;left:0!important;top:0!important;transform:translate('+(rect.left+x)+'px,'+(rect.top+y)+'px)!important;width:'+(rect.width-x-pad('Right'))+'px!important;height:'+(rect.height-y-pad('Bottom'))+'px!important;border-radius:'+s.borderRadius+'!important'
   if(el.style.cssText!==item.style||style!==item.last){
     el.style.cssText=style;item.style=el.style.cssText;item.last=style
   }
   // A scrolling reader can crop its pages inside a smaller viewport.
   let l=0,r=0,t=0,b=0
   for(let p=node.parentElement;p&&p!==document.body;p=p.parentElement){
     const a=getComputedStyle(p)
     if(a.display==='none'||a.opacity==='0'){el.hidden=true;return}
     if(a.overflowX==='visible'&&a.overflowY==='visible')continue
     const box=p.getBoundingClientRect()
     if(a.overflowX!=='visible'){
       l=Math.max(l,box.left+p.clientLeft-rect.left-x)
       r=Math.max(r,rect.right-pad('Right')-box.left-p.clientLeft-p.clientWidth)
     }
     if(a.overflowY!=='visible'){
       t=Math.max(t,box.top+p.clientTop-rect.top-y)
       b=Math.max(b,rect.bottom-pad('Bottom')-box.top-p.clientTop-p.clientHeight)
     }
   }
   const clip='inset('+[t,r,b,l].join('px ')+'px)'
   if(clip!==item.clip||el.style.clipPath===''){
     el.style.clipPath=clip;item.clip=clip;item.style=el.style.cssText
   }
   item.canvas.style.objectFit=s.objectFit
   item.canvas.style.objectPosition=s.objectPosition
   if(s.opacity==='0'||s.visibility==='hidden')el.hidden=true
   if(el.hidden)el.style.setProperty('display','none','important')
 }
 function align(){
   frame=0
   for(const [node,item] of items){
     if(!node.isConnected||item.src!==key(node)){remove(node,item);scan();continue}
     if(item.badge||item.state==='working'||item.near&&!item.state)progress(node,item)
     position(node,item)
     if(item.host?.hidden)item.host.style.setProperty('display','none','important')
     else if(item.host?.style.display==='none')item.host.style.setProperty('display','block','important')
   }
 }
 function update(){if(options&&!frame)frame=requestAnimationFrame(align)}
 function remove(node,item){
   observer?.unobserve(node)
   release(item)
   items.delete(node)
 }
 function scan(){
   if(queued)return
   queued=true
   requestAnimationFrame(()=>{
     queued=false
     if(!options)return
     if(currentRoute()!==route){changeChapter();return}
     for(const [node,item] of items)if(!node.isConnected||key(node)!==item.src)remove(node,item)
     for(const node of document.querySelectorAll('img,canvas')){
       if(items.has(node)||!candidate(node))continue
       items.set(node,{src:key(node)})
       observer.observe(node)
     }
     update()
   })
 }
 async function page(node){
   const w=node.naturalWidth||node.width,h=node.naturalHeight||node.height
   if(w*h>28000000||Math.max(w,h)>15500)throw Error('Split this long image before translating.')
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
 async function pump(){
   if(!options)return
   const capacity=options.mode==='quality'?4:1
   if(running>capacity)return
   const next=[...items].filter(([node,v])=>{
     if(!v.near||v.state)return false
     // A visible revisit can read IndexedDB while inference is busy.
     if(running<capacity)return true
     const r=node.getBoundingClientRect()
     return v.done&&r.top<innerHeight&&r.bottom>0
   }).sort(([a],[b])=>{
     const score=n=>{const r=n.getBoundingClientRect();return r.bottom<=0?innerHeight-r.bottom:Math.max(0,r.top)}
     return score(a)-score(b)
   })[0]
   if(!next)return
   const [node,item]=next,turn=epoch,t=performance.now()
   const revision=item.revision
   function valid(){
     if(turn!==epoch||items.get(node)!==item||key(node)!==item.src||currentRoute()!==route)return false
     if(node.localName==='canvas')refresh(node,item)
     return item.revision===revision
   }
   running++;item.state='working';progress(node,item)
   try{
     const payload=await page(node)
     if(!valid())return
     const request=api.runtime.sendMessage({kind:'page',options,chapter,...payload})
     void pump()
     const reply=await request
     if(!valid())return
     if(reply.offline){item.state='offline';item.message='Waiting for Raphael Sensei…';return}
     if(reply.grant){grant=reply.grant;throw Error('Allow the image host in the extension.')}
     if(reply.empty){item.state='empty';item.message='No Japanese text translated.';return}
     if(reply.error)throw Error(reply.error)
     const pic=new Image()
     pic.src=reply.image
     await pic.decode()
     if(!valid())return
     const host=document.createElement('div')
     host.dataset.raphaelOverlay=''
     host.setAttribute('aria-hidden','true')
     const c=document.createElement('canvas')
     c.width=pic.width;c.height=pic.height
     c.style.cssText='display:block;width:100%;height:100%'
     c.getContext('2d').drawImage(pic,0,0)
     host.attachShadow({mode:'closed'}).append(c)
     if(!item.near){item.state='';item.done=true;return}
     item.host=host;item.canvas=c;item.state='ready'
     document.documentElement.append(host)
     align()
     item.done=true;item.message=(reply.cached?'Cached':'Translated')+' in '+Math.round(performance.now()-t)+' ms'
   }catch(e){if(valid()){item.state='error';item.message=e.message}}
   finally{running--;update();void pump()}
 }
 function stop(){
   options=null;epoch++;original=false;grant=''
   clearInterval(heartbeat)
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
     .replace(/\s*[-|:–]?\s*(?:chapter|ch\.?|第)\s*\d.*$/i,'').trim().slice(0,120)
   if(!title){
     const parts=location.pathname.split('/').filter(Boolean)
     const index=parts.findIndex(p=>/^(chapter|ch)(?:[-_.]?[0-9].*)?$/i.test(p))
     if(index>0)title=parts[index-1].replace(/[-_]+/g,' ').trim().slice(0,120)
   }
   return title
 }
 let detectedTitle
 function changeChapter(){
   const title=seriesTitle()
   const series=title&&title!==detectedTitle?title:options.series
   start({...options,series})
 }
 function start(config){
   detectedTitle=seriesTitle()
   stop();options=config
   route=currentRoute()
   chapter=route
   api.runtime.sendMessage({kind:"chapter",chapter}).catch(()=>{})
   heartbeat=setInterval(pulse,450)
   const generation=epoch
   observer=new IntersectionObserver(entries=>{
     if(generation!==epoch)return
     for(const e of entries){
       const item=items.get(e.target)
       if(!item)continue
       item.near=e.isIntersecting
       if(item.near)refresh(e.target,item)
       else if(item.host){release(item);item.state='';item.message=''}
     }
     update();void pump()
   },{rootMargin:config.mode==='quality'?'0px 0px 450% 0px':
     config.mode==='instant'?'0px 0px 260% 0px':'0px 0px 110% 0px'})
   mutation=new MutationObserver(scan)
   mutation.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset','class','width','height','hidden']})
   window.addEventListener('scroll',scroll,true)
   window.addEventListener('resize',scan)
   document.addEventListener('load',scan,true)
   document.addEventListener('keydown',toggle)
   scan()
 }
 function resume(){
   for(const item of items.values())if(item.state==='offline'){item.state='';item.message=''}
   void pump()
 }
 api.runtime.onMessage.addListener((m,_,reply)=>{
   if(m.action==='connected'&&options)resume()
   if(m.action==='start')start(m.options)
   if(m.action==='stop')stop()
   if(m.action==='original'){original=!original;update()}
   const title=seriesTitle()
   reply({enabled:!!options,original,status:visibleStatus(),grant,ready:[...items.values()].filter(i=>i.done).length,count:items.size,title,options})
 })
})()
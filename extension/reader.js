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
   item.host=item.picture=item.badge=item.last=null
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
     if(item.near&&!item.lookedAhead&&options&&node.localName==='img')preload(node,item)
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
 // Let the browser load only nearby pages of the same dimensions.
 // Quality can then share model startup across the queued pictures.
 function preload(node,item){
   const first=node.getBoundingClientRect()
   if(first.top>=innerHeight||first.bottom<=0)return
   item.lookedAhead=true
   const limit=options.mode==='quality'?3:options.mode==='instant'?2:1
   let count=0
   for(const next of document.images){
     if(next===node||!next.src||next.closest('nav,aside,header,footer,[role="banner"],[role="advertisement"],[hidden]'))continue
     const r=next.getBoundingClientRect()
     if(r.right<=0||r.left>=innerWidth||r.top<first.bottom-1||r.top>innerHeight*5.5||Math.abs(r.width-first.width)>2||r.height<165)continue
     if(++count>limit)break
     if(next.loading==='lazy'&&!next.complete){
       const loading=next.getAttribute('loading')
       next.loading='eager'
       next.setAttribute('loading',loading)
     }
   }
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
   if(!options||capturing)return
   const capacity=options.mode==='quality'?4:options.mode==='instant'?3:1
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
     const position=options.mode!=='fast'?Math.round(node.getBoundingClientRect().top+window.scrollY):undefined
     const request=api.runtime.sendMessage({kind:'page',options,chapter,position,...payload})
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
     // Keep the decoded image tied to this page until its source changes.
     // Browsers can evict decoded image pixels under memory pressure.
     pic.style.cssText='display:block;width:100%;height:100%'
     host.attachShadow({mode:'closed'}).append(pic)
     item.host=host;item.picture=pic;item.state='ready'
     host.style.cssText="position:absolute;display:none"
     align()
     item.done=true;item.message=(reply.cached?'Cached':'Translated')+' in '+Math.round(performance.now()-t)+' ms'
     if(reply.queued>=1000)item.message+=' ('+(reply.queued/1000).toFixed(1)+' s queued)'
   }catch(e){if(valid()){item.state='error';item.message=e.message}}
   finally{if(turn===epoch){running--;update();void pump()}}
 }
 function stop(){
   options=null;epoch++;running=0;capturing=false;original=false;grant=''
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
       else if(item.host&&e.target.localName==='canvas'){release(item);item.state='';item.message=''}
     }
     update();void pump()
   },{rootMargin:config.mode==='quality'?'100% 0px 450% 0px':
     config.mode==='instant'?'100% 0px 375% 0px':'100% 0px 110% 0px'})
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
   if(m.action==='stop'){stop();api.runtime.sendMessage({kind:'stop'}).catch(()=>{})}
   if(m.action==='original'){original=!original;update()}
   const title=seriesTitle()
   reply({enabled:!!options,original,status:visibleStatus(),grant,ready:[...items.values()].filter(i=>i.done).length,count:items.size,title,options})
 })
})()
'use strict'
const $=id=>document.getElementById(id)
const token=location.hash.slice(1)||sessionStorage.getItem('session')
if(token)sessionStorage.setItem('session',token)
history.replaceState(null,'','/')
let books=[],pos=0,zoom=1,wide=false,request=0,src,listing=0
const paper=$('paper'),page=$('page')
const series=()=>books.find(b=>b.id===$('series').value)
const chapter=()=>series()?.chapters.find(c=>c.name===$('chapter').value)
const mark=()=>JSON.stringify([series().id,chapter().name])
function message(text){
 $('notice').textContent=$('warning').textContent=text
 $('warning').hidden=!text
}
const act=fn=>async()=>{try{message('');await fn()}catch(e){message(e.message||'Reconnect to the computer.')}}
async function api(url,body){
 const res=await fetch('/api/'+url,{headers:{Authorization:'Bearer '+token},method:body?'POST':'GET',body})
 if(!res.ok)throw Error((await res.json()).error)
 return url.startsWith('page/')?URL.createObjectURL(await res.blob()):res.json()
}
let descending=false
$('order').onclick=()=>{
 descending=!descending
 $('order').textContent=descending?'Descending':'Ascending'
 select($('chapter').value)
}
function select(name){
 $('openSeries').hidden=!series()
 $('destination').value=series()?.title||''
 if(!series())return
 const chapters=[...(series()?.chapters||[])]
 if(descending)chapters.reverse()
 const shortName=c=>c.corrected?'Chapter '+c.number+' '+c.name.match(/\((?:fast|quality)\)$/)?.[0]:c.name.replace(/^.*[ _.-]((?:chapter|ch)[ _.-]*\d.*)$/i,'$1')
 const names=new Map()
 for(const c of chapters)names.set(shortName(c),1+(names.get(shortName(c))||0))
 const label=c=>names.get(shortName(c))===1?shortName(c):c.name
 $('chapter').replaceChildren(...chapters.map(c=>new Option(label(c)+' · '+c.pages.length+(c.pages.length===1?' page':' pages')+(c.duration?' · '+c.duration:''),c.name)))
 if(chapters.some(c=>c.name===name))$('chapter').value=name
 $('read').disabled=!chapters.length
 if(!books.length)message('Create your first series.')
 else if(!chapters.length)message('Send a chapter to start translating.')
}
let covers=[],coverWatch
function cards(){
 for(const url of covers)URL.revokeObjectURL(url)
 covers=[]
 $('covers').replaceChildren()
 coverWatch?.disconnect()
 const watch=coverWatch=new IntersectionObserver(entries=>{
   for(const e of entries)if(e.isIntersecting){
     const img=e.target
     watch.unobserve(img)
     api('page/'+img.dataset.id).then(url=>{
       if(!img.isConnected)return URL.revokeObjectURL(url)
       img.src=url;covers.push(url)
     }).catch(()=>img.alt='Refresh cover')
   }
 })
 for(const b of books){
   const btn=document.createElement('button'),img=new Image(),text=document.createElement('span')
   text.textContent=b.title;img.alt=''
   if(b.cover||b.chapters.length){img.dataset.id=b.cover||b.chapters[0].pages[0];watch.observe(img)}
   if(b.cover||b.chapters.length)btn.append(img)
   else{
     const empty=document.createElement('div')
     empty.className='emptyCover'
     empty.textContent='No chapters yet'
     btn.append(empty)
   }
   btn.append(text)
   btn.onclick=()=>{$('series').value=b.id;message('');select();window.scrollTo(0,0)}
   $('covers').append(btn)
 }
}
let continuous=false,watchPages,stripWidth=0
function theme(light){
 document.body.classList.toggle('light',light)
 $('appearance').textContent=$('readerTheme').textContent=light?'Dark':'Light'
 localStorage.setItem('appearance',light?'light':'dark')
}
theme(localStorage.getItem('appearance')==='light')
$('appearance').onclick=$('readerTheme').onclick=()=>theme(!document.body.classList.contains('light'))
$('create').onclick=act(async()=>{
 const title=prompt('New series name')?.trim()
 if(!title)return
 const b=await api('series?'+new URLSearchParams({title}),new Blob([]))
 await load()
 $('series').value=b.id;select()
 document.querySelector('details').open=true
})
let run
function collect(){
 const selected=chapter(),mode=selected.name.match(/\((fast|quality)\)$/)?.[0]
 const pages=[],ratios=[],entries=[]
 for(const c of series().chapters){
   if(mode&&!c.name.endsWith(mode))continue
   const first=pages.length
   c.pages.forEach((id,j)=>{
     entries.push({name:c.name,first,j,total:c.pages.length})
     pages.push(id);ratios.push(c.ratios[j])
   })
 }
 run={pages,ratios,entries}
 return pages.indexOf(selected.pages[0])
}
function updateCount(i){
 const item=run.entries[i]
 pos=i
 const crossed=$('chapter').value!==item.name
 $('chapter').value=item.name
 $('count').textContent=(item.j+1)+' / '+item.total
 $('count').title=item.name
 $('prev').disabled=!i;$('next').disabled=i===run.pages.length-1
 localStorage.setItem(mark(),run.pages[i])
 if(crossed){
   const note=$('chapterNote')
   note.textContent=$('chapter').selectedOptions[0].textContent.split(' · ')[0]
   note.hidden=false
   clearTimeout(note.timer);note.timer=setTimeout(()=>note.hidden=true,1500)
 }
}
function clearStrip(){
 watchPages?.disconnect()
 watchPages=null
 for(const img of paper.querySelectorAll('img[data-num]'))if(img.src)URL.revokeObjectURL(img.src)
 paper.replaceChildren(page)
 paper.classList.remove('strip')
}
function anchorAt(x,y){
 const el=continuous?paper.firstElementChild:page
 const r=el.getBoundingClientRect()
 return {x:(x-r.left)/r.width,y:(y-r.top)/r.width}
}
function restoreAnchor(a,x,y){
 const r=(continuous?paper.firstElementChild:page).getBoundingClientRect()
 paper.scrollBy(r.left+a.x*r.width-x,r.top+a.y*r.width-y)
}
function stripSize(value,keep=true){
 if(!paper.children[pos])return
 const offset=(paper.scrollTop-paper.children[pos].offsetTop)/(stripWidth||1)
 const cx=(paper.scrollLeft+paper.clientWidth/2-Math.max(0,(paper.clientWidth-stripWidth)/2))/(stripWidth||1)
 $('reader').style.setProperty('--toolbar',document.querySelector('nav').offsetHeight+'px')
 zoom=Math.max(.5,Math.min(6,value))
 stripWidth=paper.clientWidth*zoom
 paper.style.setProperty('--strip-width',stripWidth+'px')
 paper.scrollTo(keep?cx*stripWidth-paper.clientWidth/2:0,paper.children[pos].offsetTop+(keep?offset*stripWidth:0))
}
function buildStrip(index,keep){
 const x=paper.scrollLeft,anchor=paper.children[pos],offset=keep&&anchor?paper.scrollTop-anchor.offsetTop:0
 const {pages,ratios}=run
 request++
 clearStrip()
 paper.classList.add('strip')
 const observer=watchPages=new IntersectionObserver(entries=>{
   for(const entry of entries){
     const img=entry.target
     if(!entry.isIntersecting){
       img.dataset.live=''
       if(img.src){URL.revokeObjectURL(img.src);img.removeAttribute('src')}
       continue
     }
     if(img.dataset.live)continue
     img.dataset.live='1'
     api('page/'+pages[+img.dataset.num]).then(url=>{
       if(watchPages!==observer||!img.dataset.live||!img.isConnected||img.src)URL.revokeObjectURL(url)
       else img.src=url
     }).catch(e=>{if(observer===watchPages)message(e.message)})
   }
 },{root:paper,rootMargin:Math.ceil(Math.max(paper.clientHeight,paper.clientWidth*1.6))+'px 0px'})
 paper.replaceChildren(...pages.map((id,i)=>{
   const img=new Image()
   img.dataset.num=i;img.alt='Page '+(i+1);img.style.aspectRatio=String(ratios[i])
   observer.observe(img)
   return img
 }))
 updateCount(index)
 stripSize(zoom,false)
 if(keep)paper.scrollTo(x,paper.children[index].offsetTop+offset)
}
paper.onscroll=()=>{
 if(!continuous||!watchPages||!chapter())return
 let i=0
 while(i+1<paper.children.length&&paper.children[i+1].offsetTop<=paper.scrollTop+1)i++
 if(paper.scrollTop>0&&paper.scrollTop+paper.clientHeight>=paper.scrollHeight-1)i=paper.children.length-1
 if(i!==pos)updateCount(i)
}
$('strip').onclick=act(async()=>{
 cancelGesture();flush();continuous=!continuous;zoom=1;wide=false
 $('fit').hidden=continuous
 $('strip').textContent=continuous?'Single page':'Continuous'
 if(continuous)buildStrip(pos,false)
 else {clearStrip();await show(pos)}
})
const options=$('options')
document.addEventListener('click',e=>{
 if(!e.target.closest('#options summary'))options.open=false
})
let start,pinch,mouse,tapTimer,lastTap,holdTimer,held
function openOptions(){
 $('reader').classList.remove('quiet')
 options.open=true
}
paper.oncontextmenu=e=>{e.preventDefault();openOptions()}
for(const event of ['gesturestart','gesturechange','gestureend']){
 paper.addEventListener(event,e=>e.preventDefault(),{passive:false})
}
const reversed=()=>localStorage.getItem('rtl')==='yes'
function direction(){
 $('direction').textContent=reversed()?'Right to left':'Left to right'
}
direction()
$('direction').onclick=()=>{localStorage.setItem('rtl',reversed()?'no':'yes');direction()}
let preview
function settle(back=true){
 const p=preview
 if(!p)return
 preview=null
 paper.classList.remove('sliding')
 page.style.transform=''
 if(!back||!p.x){p.img.remove();return}
 const motion={duration:150,easing:'ease-out'}
 page.animate([{transform:'translateX('+p.x+'px)'},{transform:'none'}],motion)
 p.img.animate([{transform:p.img.style.transform},{transform:'translateX('+p.side*paper.clientWidth+'px)'}],motion).finished.then(()=>p.img.remove())
}
function follow(x,y){
 if(!preview&&(!canSlide()||Math.abs(x)<6||Math.abs(x)<Math.abs(y)*1.3))return
 const side=x<0?1:-1,id=run.pages[pos+side*(reversed()?-1:1)]
 if(preview&&preview.side!==side)settle(false)
 if(!id)return
 if(!preview){
   const img=new Image(),r=paper.getBoundingClientRect()
   const p=preview={img,side,x:0,time:performance.now()}
   img.alt='';img.className='neighbor'
   const w=wide?r.width:Math.min(r.width,r.height*run.ratios[pos+side*(reversed()?-1:1)])
   Object.assign(img.style,{position:'fixed',width:w*zoom+'px',left:(r.width-w*zoom)/2+'px',top:r.top+Math.max(0,(r.height-w*zoom/run.ratios[pos+side*(reversed()?-1:1)])/2)+'px',pointerEvents:'none'})
   paper.classList.add('sliding')
   $('reader').append(img)
   prepare(id).then(image=>{if(preview===p)img.src=image.src},()=>settle(false))
 }
 const now=performance.now()
 preview.velocity=(x-preview.x)/Math.max(8,now-preview.time)
 preview.time=now
 preview.x=Math.sign(x)*Math.min(paper.clientWidth,Math.abs(x))
 page.style.transform='translateX('+preview.x+'px)'
 preview.img.style.transform='translateX('+(preview.x+side*paper.clientWidth)+'px)'
}
function cancelGesture(){
 clearTimeout(holdTimer);settle(false)
 clearTimeout(tapTimer);start=pinch=mouse=lastTap=null
 page.getAnimations().forEach(a=>a.cancel())
 page.style.transform=''
 paper.classList.remove('dragging')
}
function reset(){
 cancelGesture();$('reader').classList.remove('quiet');wide=false
 size(1,false)
 if(!continuous)paper.scrollTo(0,0)
}
function tap(x,y){
 if(lastTap&&performance.now()-lastTap.time<300&&Math.hypot(lastTap.x-x,lastTap.y-y)<35){
   clearTimeout(tapTimer);lastTap=null
   if(zoom>1.01||wide){
     wide=false;magnify(1,x,y)
   }else magnify(Math.max(2,Math.min(4,1.4*paper.clientWidth/paper.firstElementChild.width)),x,y)
   return
 }
 lastTap={x,y,time:performance.now()}
 clearTimeout(tapTimer)
 tapTimer=setTimeout(()=>{
   lastTap=null
   if(x>=paper.clientWidth*.3&&x<=paper.clientWidth*.7){
     $('reader').classList.toggle('quiet')
     return
   }
   if(continuous||zoom>1.01||wide)return
   if(x<paper.clientWidth*.3||x>paper.clientWidth*.7)turn((x<paper.clientWidth/2?-1:1)*(reversed()?-1:1))

 },300)
}
const canSlide=()=>!continuous&&zoom<=1.01&&paper.scrollWidth<=paper.clientWidth+1
function slide(x,y){
 const fast=preview&&performance.now()-preview.time<100&&preview.velocity*Math.sign(x)>.55
 if((!preview&&!canSlide())||Math.abs(x)<(fast?35:paper.clientWidth*.32)||Math.abs(x)<Math.abs(y)*1.25){settle();return false}
 turn((x<0?1:-1)*(reversed()?-1:1))
 return true
}
function turn(d){act(()=>show(pos+d))()}
paper.ondragstart=()=>false
paper.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'||e.button!==0)return
 e.preventDefault();paper.setPointerCapture(e.pointerId)
 mouse={x:e.clientX,y:e.clientY,left:paper.scrollLeft,top:paper.scrollTop}
 paper.classList.add('dragging')
})
paper.addEventListener('pointermove',e=>{
 if(!mouse||e.pointerType==='touch')return
 const x=e.clientX-mouse.x,y=e.clientY-mouse.y
 if(Math.hypot(x,y)>5)mouse.drag=true
 if(mouse.drag){
   follow(x,y)
   if(!preview)paper.scrollTo(mouse.left-x,mouse.top-y)
 }
})
paper.addEventListener('pointerup',e=>{
 if(!mouse||e.pointerType==='touch')return
 const m=mouse;mouse=null;paper.classList.remove('dragging')
 if(m.drag)slide(e.clientX-m.x,e.clientY-m.y)
 else tap(e.clientX,e.clientY)
})
paper.addEventListener('lostpointercapture',e=>{if(e.pointerType!=='touch'&&mouse){settle();mouse=null;paper.classList.remove('dragging')}})

function pair(t){
 const [a,b]=t
 return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,d:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))}
}
function magnify(value,x,y,a=anchorAt(x,y)){
 if(!continuous&&!page.naturalWidth)return
 size(value,false)
 restoreAnchor(a,x,y)
}
paper.addEventListener('wheel',e=>{
 if(preview)cancelGesture()
 if(e.shiftKey){e.preventDefault();paper.scrollBy(0,e.deltaY||e.deltaX);return}
 e.preventDefault()
 magnify(zoom*Math.exp(-Math.max(-.4,Math.min(.4,e.deltaY*(e.deltaMode?0.06:.002)))),e.clientX,e.clientY)
},{passive:false})
paper.addEventListener('touchmove',e=>{
 if(start&&e.touches.length===1){
   const dx=e.touches[0].clientX-start.clientX,dy=e.touches[0].clientY-start.clientY
   if(Math.hypot(dx,dy)>6)clearTimeout(holdTimer)
   follow(dx,dy)
   if(preview&&e.cancelable)e.preventDefault()
   return
 }
 if(!pinch||e.touches.length!==2)return
 if(e.cancelable)e.preventDefault()
 const t=pair(e.touches)
 magnify(pinch.zoom*t.d/pinch.d,t.x,t.y,pinch.anchor)
},{passive:false})
paper.addEventListener('touchstart',e=>{
 clearTimeout(holdTimer)
 held=false
 if(e.touches.length===1)holdTimer=setTimeout(()=>{
   if(!start)return
   held=true;start=null;clearTimeout(tapTimer);lastTap=null
   openOptions()
 },520)
 if(e.touches.length===2){
   settle(false);clearTimeout(tapTimer);lastTap=null
   const t=pair(e.touches)
   pinch={zoom,d:t.d,anchor:anchorAt(t.x,t.y)}
   if(e.cancelable)e.preventDefault()
 }
 start=e.touches.length===1?e.touches[0]:null
},{passive:false})
paper.addEventListener('touchcancel',()=>{clearTimeout(holdTimer);settle();pinch=start=null})
paper.addEventListener('touchend',e=>{
 clearTimeout(holdTimer);pinch=null
 if(held){held=false;if(e.cancelable)e.preventDefault();return}
 if(!start)return
 const t=e.changedTouches[0],x=t.clientX-start.clientX,y=t.clientY-start.clientY
 start=null
 if(!preview&&Math.hypot(x,y)<8)tap(t.clientX,t.clientY)
 else slide(x,y)
},{passive:false})
document.addEventListener('keydown',e=>{
 if($('reader').hidden||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('input,select'))return
 const rtl=reversed()?-1:1
 switch(e.key){
 case 'ArrowRight':turn(rtl);break
 case 'ArrowLeft':turn(-rtl);break
 case 'PageDown':turn(1);break
 case 'PageUp':turn(-1);break
 case 'Home':act(()=>show(run.entries[pos].first))();break
 case 'End':act(()=>show(run.entries[pos].first+run.entries[pos].total-1))();break
 case 'ArrowDown':case 'ArrowUp':case ' ':
   if(e.key===' '&&e.target.matches('button,summary'))return
   if(continuous||paper.scrollHeight>paper.clientHeight)paper.scrollBy({top:(e.key==='ArrowUp'||e.shiftKey?-1:1)*paper.clientHeight*.8,behavior:'smooth'})
   else turn(e.key==='ArrowUp'||e.shiftKey?-1:1)
   break
 case '0':reset();break
 case '+':case '=':case '-':magnify(zoom*(e.key==='-'?.8:1.25),innerWidth/2,innerHeight/2);break
 case 'Escape':if(options.open)options.open=false;else $('back').click();break
 default:return
 }
 e.preventDefault()
})

async function load(keep=false){
 const num=++listing,old=$('series').value,name=$('chapter').value,id=run?.pages[pos]
 const result=await api('library')
 if(num!==listing)return
 if(keep&&!result.find(b=>b.id===old)?.chapters.some(c=>c.name===name))throw Error('Chapter unavailable. Return to the library.')
 books=result
 $('series').replaceChildren(new Option('Choose a series',''),...books.map(b=>new Option(b.title,b.id)))
 if(books.some(b=>b.id===old))$('series').value=old
 select(name)
 if(keep){
   flush()
   const first=collect(),pages=run.pages,index=pages.indexOf(id)
   if(continuous)return buildStrip(index<0?first:index,index>=0)
   await show(index<0?first:index,index>=0)
 }else cards()
}
function size(ratio=zoom,center=true){
 if(continuous)return stripSize(ratio,center)
 const cx=(paper.scrollLeft+paper.clientWidth/2)/page.width,cy=(paper.scrollTop+paper.clientHeight/2)/page.height
 zoom=Math.max(.5,Math.min(ratio,8))
 $('reader').style.setProperty('--toolbar',document.querySelector('nav').offsetHeight+'px')
 const fit=paper.clientHeight*page.naturalWidth/page.naturalHeight
 page.style.width=zoom*(wide?paper.clientWidth:Math.min(paper.clientWidth,fit))+'px'
 paper.classList.toggle('pannable',page.width>paper.clientWidth+1)
 paper.scrollTo(center?cx*page.width-paper.clientWidth/2:0,center?cy*page.height-paper.clientHeight/2:0)
}
const nearby=new Map()
function prepare(id){
 if(!nearby.has(id)){
   const pending=api('page/'+id).then(async url=>{
     const image=new Image()
     image.src=url
     try{await image.decode();return image}
     catch{URL.revokeObjectURL(url);throw Error('Refresh when the page finishes saving.')}
   })
   nearby.set(id,pending)
   pending.catch(()=>{if(nearby.get(id)===pending)nearby.delete(id)})
 }
 return nearby.get(id)
}
function flush(keep=[]){
 for(const [id,p] of nearby)if(!keep.includes(id)){
   nearby.delete(id)
   p.then(img=>URL.revokeObjectURL(img.src),()=>{})
 }
}
async function show(i,keep=false){
 clearTimeout(tapTimer);lastTap=null
 const pages=run.pages,id=pages[i]
 if(!id){settle();return}
 if(continuous){
   updateCount(i);paper.scrollTo(0,paper.children[i].offsetTop);return
 }
 const n=++request
 const img=await prepare(id).catch(e=>{settle();throw e})
 if(n!==request)return
 const x=paper.scrollLeft,y=paper.scrollTop
 const direction=Math.sign(i-pos)*(reversed()?-1:1)
 const shift=preview?.x||0
 settle(false)
 const animate=direction&&!keep&&!$('reader').hidden&&page.complete&&page.naturalWidth&&!matchMedia('(prefers-reduced-motion: reduce)').matches
 let last
 if(animate){
   const r=page.getBoundingClientRect()
   last=page.cloneNode()
   last.removeAttribute('id');last.alt=''
   Object.assign(last.style,{position:'fixed',left:r.left+'px',top:r.top+'px',width:r.width+'px',pointerEvents:'none'})
   $('reader').append(last)
 }
 $('library').hidden=true;$('reader').hidden=false
 if(src&&src!==img.src)URL.revokeObjectURL(src)
 nearby.delete(id)
 page.src=src=img.src
 updateCount(i)
 size(zoom,false)
 if(keep)paper.scrollTo(x,y)
 if(last){
   const distance=direction*paper.clientWidth
   const motion={duration:Math.max(65,195*(1-Math.abs(shift/distance))),easing:'ease-out'}
   last.animate([{transform:'translateX('+shift+'px)'},{transform:'translateX('+(-distance)+'px)'}],motion).finished.finally(()=>last.remove())
   page.animate([{transform:'translateX('+(distance+shift)+'px)'},{transform:'none'}],motion)
 }
 const neighbors=[pages[i-1],pages[i+1]].filter(Boolean)
 flush(neighbors)
 for(const neighbor of neighbors)prepare(neighbor)
}
$('series').onchange=act(()=>select())
$('refresh').onclick=act(()=>load())
$('reload').onclick=act(()=>load(true))
$('read').onclick=act(()=>show(collect()+Math.max(0,chapter().pages.indexOf(localStorage.getItem(mark())))))
$('next').onclick=act(()=>show(pos+1))
$('prev').onclick=act(()=>show(pos-1))
$('fit').onclick=()=>{wide=true;size(1,false)}
$('reset').onclick=reset
window.onresize=()=>{if(!$('reader').hidden)size()}
$('back').onclick=act(async()=>{
 cancelGesture();flush();$('chapterNote').hidden=true;$('reader').classList.remove('quiet')
 continuous=false;$('fit').hidden=false;clearStrip();$('strip').textContent='Continuous'
 request++;listing++;$('reader').hidden=true;$('library').hidden=false
 wide=false;zoom=1
 if(src){URL.revokeObjectURL(src);src=null;page.removeAttribute('src')}
 await load()
})
async function jobs(){
 const rows=await api('jobs')
 $('jobs').replaceChildren(...rows.slice(0,6).map(j=>{
   const p=document.createElement('p');p.textContent=j.name+' · '+j.status+(j.elapsed?' in '+j.elapsed:'');return p
 }))
}
$('files').onchange=act(async()=>{
 const file=$('files').files[0]
 if(!file)return
 const old=$('destination').value
 const {title}=await api('suggest?'+new URLSearchParams({name:file.name}))
 if(file===$('files').files[0]&&old===$('destination').value&&title&&(!series()||/\.(cbz|zip)$/i.test(file.name)))$('destination').value=title
})
$('send').onclick=act(async()=>{
 const items=Array.from($('files').files),title=$('destination').value.trim(),mode=$('mode').value
 if(!items.length||!title)throw Error('Enter a series name and choose at least one file.')
 $('send').disabled=true
 try{
   const target=books.find(b=>b.title.toLowerCase()===title.toLowerCase())||await api('series?'+new URLSearchParams({title}),new Blob([]))
   const book=target.id
   if(book!==series()?.id){await load();$('series').value=book;select()}
   for(const file of items){
     message('Sending '+file.name)
     await api('translate?'+new URLSearchParams({book,mode,name:file.name}),file)
   }
   $('files').value='';message('Sent. Refresh to see saved pages.')
   await jobs()
 }finally{$('send').disabled=false}
})
act(async()=>{await load();await jobs()})()
setInterval(()=>{if(!document.hidden&&!$('library').hidden)jobs().catch(e=>message(e.message))},5000)

{
let preview,translated
$('quickFile').onchange=()=>{
 const file=$('quickFile').files[0]
 if(!file)return
 for(const url of [preview,translated])if(url)URL.revokeObjectURL(url)
 preview=URL.createObjectURL(file)
 translated=null
 $('quickPage').src=preview
 $('quickPage').hidden=false
 $('quickToggle').hidden=true
 $('quickStatus').textContent=''
}
$('quickSend').onclick=async()=>{
 const file=$('quickFile').files[0],series=$('quickName').value.trim(),mode=$('quickMode').value
 const status=$('quickStatus')
 if(!file||!series){status.textContent='Choose an image and enter a series name.';return}
 $('quickFile').disabled=$('quickSend').disabled=true
 const headers={Authorization:'Bearer '+token}
 try{
   status.textContent='Translating…'
   const start=performance.now()
   let r=await fetch('/api/overlay?'+new URLSearchParams({series,mode}),{method:'POST',headers,body:file})
   while(r.status===202)r=await fetch('/api/overlay?id='+(await r.json()).id,{headers})
   if(!r.ok)throw Error((await r.json()).error)
   if(r.headers.get('content-type')!=='image/png'){status.textContent='No Japanese text translated.';return}
   if(translated)URL.revokeObjectURL(translated)
   translated=URL.createObjectURL(await r.blob())
   $('quickPage').src=translated
   $('quickToggle').hidden=false
   $('quickToggle').textContent='Show original'
   status.textContent='Translated in '+Math.round(performance.now()-start)+' ms'
 }catch(e){status.textContent=e.message}
 finally{$('quickFile').disabled=$('quickSend').disabled=false}
}
$('quickToggle').onclick=()=>{
 const original=$('quickPage').src===translated
 $('quickPage').src=original?preview:translated
 $('quickToggle').textContent=original?'Show English':'Show original'
}

}

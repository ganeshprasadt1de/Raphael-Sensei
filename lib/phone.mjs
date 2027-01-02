import {overlays} from './overlay.mjs'
const overlay=overlays()
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {randomBytes,createHash,createHmac,createCipheriv,createDecipheriv} from 'node:crypto'
import {Readable} from 'node:stream'
import {createRequire} from 'node:module'
import {createInterface} from 'node:readline'
import {parseName} from './names.mjs'
import {shelf} from './shelf.mjs'
import {validBook} from './story.mjs'

const root=path.dirname(import.meta.dirname), books=path.join(root,'books')
const local=process.argv[2]==='--browser'
const ip=local?'127.0.0.1':process.argv[2]
const chromeOrigin='chrome-extension://nmkahgofdjnfpdebbegneonmjanbjfdd'
const privateIP=s=>s==='127.0.0.1'||/^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(s)
if(!privateIP(ip))throw Error('Select your home network.')
const pairing=local?null:process.env.RAPHAEL_PHONE_PAIR
delete process.env.RAPHAEL_PHONE_PAIR
if(pairing&&!/^[\w-]{32}$/.test(pairing))throw Error('Invalid phone pairing.')
const epoch=randomBytes(24).toString('base64url')
const sign=label=>createHmac('sha256',pairing).update(label).digest('hex')
const key=local||!pairing?randomBytes(24).toString('base64url'):Buffer.from(sign('session:'+epoch).slice(0,32),'hex')
const received=new Set()
async function pairedRequest(req,res){
  const size=Number(req.headers['content-length'])
  if(!(size>28&&size<=16777216+32768))fail(400,'Invalid packet size.')
  const parts=[]
  for await(const part of req)parts.push(part)
  const packet=Buffer.concat(parts),iv=packet.subarray(0,12),id=iv.toString('hex')
  if(received.has(id))fail(409,'Repeated request.')
  let clear
  try{
    const decrypt=createDecipheriv('aes-128-gcm',key,iv)
    decrypt.setAAD(Buffer.from('request'))
    decrypt.setAuthTag(packet.subarray(-16))
    clear=Buffer.concat([decrypt.update(packet.subarray(12,-16)),decrypt.final()])
  }catch{fail(401,'Reconnect to the laptop.')}
  received.add(id)
  function sendResult(status,headers,body){
    const nonce=randomBytes(12),encrypt=createCipheriv('aes-128-gcm',key,nonce)
    encrypt.setAAD(Buffer.from('reply:'+id))
    res.writeHead(200,{'Content-Type':'application/octet-stream'})
    res.end(Buffer.concat([nonce,encrypt.update(JSON.stringify([status,headers])+'\n'),encrypt.update(body),encrypt.final(),encrypt.getAuthTag()]))
  }
  const json=(status,obj)=>sendResult(status,{'Content-Type':'application/json'},JSON.stringify(obj))
  try{
    const end=clear.indexOf(10)
    if(end<0||end>32000)fail(400,'Invalid message.')
    const [suffix,method,stamp]=JSON.parse(clear.toString('utf8',0,end))
    const url=new URL('/api/overlay'+suffix,'http://'+host)
    const body=clear.subarray(end+1),input=Readable.from([body])
    input.method=method
    input.headers={'content-length':String(body.length),'x-raphael-read-at':stamp}
    if(url.pathname==='/api/overlay/read'&&method==='POST'){
      await saveReading(input)
      return json(200,{ok:true})
    }
    if(!['/api/overlay','/api/overlay/info'].includes(url.pathname))fail(403,'Extension only.')
    const output={writeHead(status,headers){this.status=status;this.headers=headers},
      end(bytes){sendResult(this.status,this.headers,bytes)}}
    await overlay.route(input,output,url,json)
  }catch(e){if(!res.headersSent)json(e.status||500,{error:e.status?e.message:'Translation unavailable.'})}
}
const idFor=s=>createHash('sha256').update(s).digest('hex').slice(0,32)
const send=obj=>console.log(JSON.stringify(obj))
const files=new Map(),jobs=[],queue=[]
const dimensions=new Map()
function readShape(file){
  const stat=fs.statSync(file)
  const cached=dimensions.get(file)
  if(cached?.time===stat.mtimeMs)return cached.ratio
  const head=Buffer.alloc(24),fd=fs.openSync(file,'r')
  try{if(fs.readSync(fd,head)!==24)return null}finally{fs.closeSync(fd)}
  const w=head.readUInt32BE(16),h=head.readUInt32BE(20)
  if(!w||!h)return null
  const ratio=w/h
  dimensions.set(file,{time:stat.mtimeMs,ratio})
  return ratio
}
const list=dir=>fs.existsSync(dir)&&!fs.lstatSync(dir).isSymbolicLink()?fs.readdirSync(dir,{withFileTypes:true}):[]
const regular=f=>fs.existsSync(f)&&fs.lstatSync(f).isFile()
function library(){
  files.clear()
  const series=[]
  for(const d of list(books)){
    if(!d.isDirectory()||!validBook(d.name)||d.name==='benchmark')continue
    const base=path.join(books,d.name),info=path.join(base,'series.json')
    if(!regular(info))continue
    let title,numbers
    try{const data=JSON.parse(fs.readFileSync(info,'utf8').replace(/^\uFEFF/,''));title=data.title||d.name;numbers=data.chapterNumbers||{}}catch{continue}
    let times={}
    const groups=new Map(),out=path.join(base,'output'),edited=path.join(out,'edited')
    const clock=path.join(out,'chapter-times.json')
    if(regular(clock))try{times=JSON.parse(fs.readFileSync(clock,'utf8'))}catch{}
    const edits=new Set(list(edited).filter(e=>e.isFile()).map(e=>e.name))
    for(const f of list(out).filter(e=>e.isFile()).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}))){
      const m=f.name.match(/-(quality|fast)\.png$/)
      if(!m)continue
      const stem=f.name.match(/^(.*)-[0-9a-f]{12}-\d{4}-[0-9a-f]{7}-(?:quality|fast)\.png$/)?.[1]||'Loose pages'
      const name=stem+' ('+m[1]+')',id=idFor(d.name+'/'+f.name)
      files.set(id,path.join(edits.has(f.name)?edited:out,f.name))
      let ratio
      try{ratio=readShape(files.get(id))}catch{continue}
      if(!ratio)continue
      const number=Object.hasOwn(numbers,stem)?numbers[stem]:parseName(stem).number
      if(!groups.has(name))groups.set(name,{name,number,corrected:Object.hasOwn(numbers,stem),pages:[],ratios:[],duration:times[name]?.text,elapsedMs:times[name]?.ms})
      groups.get(name).ratios.push(ratio)
      groups.get(name).pages.push(id)
    }
    // Keep unnumbered extras in their original positions.
    const chapters=[...groups.values()]
    const ordered=chapters.filter(c=>c.number).sort((a,b)=>a.number.localeCompare(b.number,'en',{numeric:true}))
    let next=0
    const art=path.join(base,'.cache','cover-'+idFor(title)+'.jpg')
    const cover=regular(art)?idFor(d.name+'/cover/'+title):undefined
    if(cover)files.set(cover,art)
    series.push({id:d.name,title,cover,chapters:chapters.map(c=>c.number?ordered[next++]:c)})
  }
  return series
}
let receiving=false,active,host
function advance(){
  if(active||!queue.length)return
  active=queue.shift()
  send({book:active.book,file:active.file,mode:active.mode,id:active.id})
}
function discard(file){
  try{fs.unlinkSync(file)}catch{}
  try{fs.rmdirSync(path.dirname(file))}catch{}
}
const input=createInterface({input:process.stdin})
input.on('line',line=>{
  const result=JSON.parse(line)
  if(!active||active.id!==result.id)return
  active.status=result.status
  active.elapsed=result.elapsed
  active.done=!!result.done
  active.state=result.done?(result.status==='Finished'?'finished':'failed'):'running'
  if(result.done){discard(active.file);active=null;advance()}
})
input.on('close',()=>{
  overlay.close()
  server.close()
  server.closeAllConnections()
  for(const job of queue)discard(job.file)
  if(active)discard(active.file)
})
function fail(code,message){throw Object.assign(Error(message),{status:code})}
async function saveReading(req){
  let size=0
  const chunks=[]
  for await(const chunk of req){
    if((size+=chunk.length)>2048)fail(413,'Reading entry too large.')
    chunks.push(chunk)
  }
  let entry
  try{entry=JSON.parse(Buffer.concat(chunks))}catch{fail(400,'Invalid reading entry.')}
  const {site,chapter}=entry||{}
  const series=typeof entry?.series==='string'?entry.series.normalize('NFC').trim():''
  if(!series||series.length>120||/[\x00-\x1f]/.test(series)||typeof site!=='string'||
     !/^[a-z0-9.-]{1,253}$/i.test(site)||typeof chapter!=='string'||!/^\d{1,9}(?:\.\d{1,8})?$/.test(chapter))fail(400,'Invalid reading entry.')
  const dir=path.join(root,'runtime','extension-library')
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,idFor(site.toLowerCase()+'\n'+series.normalize('NFKC').toLowerCase().replace(/\s+/g,' '))+'.json')
  const last=regular(file)?JSON.parse(fs.readFileSync(file,'utf8')):null
  // Only a completed read can create a series or advance its high mark.
  if(entry.revisit===true&&(!last||Number(chapter)>Number(last.highest)||last.chapter===chapter))return
  const now=Date.now(),stamp=Number(req.headers['x-raphael-read-at'])
  const completed=Number.isSafeInteger(stamp)&&stamp>0?Math.min(stamp,now):now
  // An offline reader can reconnect after a correction or a newer read.
  if(last?.editedAt&&completed<=Date.parse(last.editedAt))return
  const highest=Number(last?.highest)>Number(chapter)?last.highest:chapter
  const older=last&&completed<=Date.parse(last.readAt)
  if(older&&highest===last.highest)return
  const row=older?{...last,highest}:{series,site,chapter,highest,readAt:new Date(completed).toISOString(),
    ...last?.editedAt&&{editedAt:last.editedAt}}
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify(row))
  fs.renameSync(tmp,file)
}
async function upload(req,url){
  const book=url.searchParams.get('book'),mode=url.searchParams.get('mode'),name=url.searchParams.get('name')||''
  if(!library().some(s=>s.id===book)||!['fast','quality'].includes(mode))fail(400,'Select a series and mode.')
  if(!/^[^ .<>:"/\\|?*\x00-\x1f][^<>:"/\\|?*\x00-\x1f]{0,117}\.(cbz|zip|png|jpe?g|webp)$/i.test(name)||/^(con|nul|prn|aux|com\d|lpt\d)\./i.test(name))fail(400,'Choose a ZIP, CBZ, JPEG, PNG or WebP with a short file name.')
  const n=Number(req.headers['content-length']),archive=/\.(zip|cbz)$/i.test(name)
  if(!Number.isSafeInteger(n)||n<1||n>(archive?700e6:64*1024**2))fail(413,'Check file size. Use up to 700 MB per archive or 64 MiB per image.')
  if(receiving||queue.length>=6||queue.reduce((s,j)=>s+j.size,n)>1.4e9)fail(429,'Upload queue full. Try again shortly.')
  receiving=true
  let file,handle
  try{
    const temp=path.join(root,'runtime','temp')
    fs.mkdirSync(temp,{recursive:true})
    file=path.join(fs.mkdtempSync(path.join(temp,'phone-')),name)
    handle=await fs.promises.open(file,'wx')
    await handle.writeFile(req)
    const head=Buffer.alloc(12)
    await handle.close();handle=undefined
    const fd=fs.openSync(file,'r')
    try{fs.readSync(fd,head)}finally{fs.closeSync(fd)}
    const hex=head.toString('hex')
    const ok=archive?hex.startsWith('504b0304'):/\.png$/i.test(name)?hex.startsWith('89504e470d0a1a0a'):/\.webp$/i.test(name)?/^52494646.{8}57454250/.test(hex):hex.startsWith('ffd8ff')
    if(!ok||fs.statSync(file).size!==n)fail(400,'File is incomplete or has a different format.')
    const job={id:randomBytes(12).toString('hex'),book,mode,name,file,size:n,status:'Waiting',done:false,state:'queued'}
    jobs.unshift(job);if(jobs.length>30)jobs.pop()
    queue.push(job);advance()
    return {id:job.id}
  }catch(e){if(handle)await handle.close();if(file)discard(file);throw e}
  finally{receiving=false}
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  function json(code,obj){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
  try{
    const addon=req.url.startsWith('/api/overlay')&&/^(chrome-extension|moz-extension):[/][/][a-z0-9-]+$/.test(req.headers.origin||'')
    if(!privateIP(req.socket.remoteAddress)||req.headers.host!==host||!addon&&req.headers.origin&&req.headers.origin!=='http://'+host)fail(403,'Use the address shown on your computer.')
    const url=new URL(req.url,'http://'+host),p=url.pathname,get=req.method==='GET'
    if(pairing){
      // Remembered readers only need translation and reading history.
      if(get&&p==='/api/overlay/pair'){
        const nonce=url.searchParams.get('nonce')
        if(!nonce||!/^[a-f0-9]{32}$/.test(nonce))fail(400,'Invalid challenge.')
        return json(200,{epoch,proof:sign('laptop:'+nonce+':'+epoch)})
      }
      if(p==='/api/overlay/secure'&&req.method==='POST')return await pairedRequest(req,res)
      if(p==='/api/overlay/info')fail(401,'Pair using the extension link.')
      fail(403,'Extension only.')
    }
    if(local){
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers['x-raphael-reader']!=='1'||
         (req.headers.origin&&req.headers.origin!==chromeOrigin))fail(403,'Use the desktop extension.')
      if(p==='/api/overlay/connect'&&req.method==='POST'&&req.headers.origin===chromeOrigin)
        return json(200,{key})
      if(p!=='/api/overlay'&&p!=='/api/overlay/info'&&p!=='/api/overlay/read')fail(403,'Browser translation only.')
    }
    if(get&&(p==='/'||p==='/reader.js')){
      const html=p==='/'
      res.setHeader('Content-Type',html?'text/html; charset=utf-8':'text/javascript; charset=utf-8')
      return res.end(fs.readFileSync(path.join(import.meta.dirname,html?'phone.html':'phone-reader.js')))
    }
    if(req.headers.authorization!=='Bearer '+key)fail(401,'Scan the current QR code on your computer.')
    if(p==='/api/overlay/read'&&req.method==='POST'){
      await saveReading(req)
      return json(200,{ok:true})
    }
    if(p==='/api/overlay'||p==='/api/overlay/info')return await overlay.route(req,res,url,json)
    if(get&&p==='/api/info')return json(200,{
      apiVersion:1,app:'Raphael Sensei',version:JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version,
      modes:['fast','quality'],formats:['zip','cbz','png','jpg','jpeg','webp'],
      maxArchiveBytes:700000000,maxImageBytes:67108864,maxWaiting:6
    })
    if(get&&p==='/api/suggest'){
      const guess=parseName((url.searchParams.get('name')||'').slice(0,256))
      if(guess.title)for(const d of list(books)){
        if(!d.isDirectory()||!validBook(d.name))continue
        const conf=path.join(books,d.name,'series.json')
        if(!regular(conf))continue
        try{
          const data=JSON.parse(fs.readFileSync(conf,'utf8'))
          if(data.importName?.toLowerCase()===guess.title.toLowerCase()){guess.title=data.title;break}
        }catch{}
      }
      return json(200,guess)
    }
    if(get&&p==='/api/library')return json(200,library())
    if(get&&(p==='/api/jobs'||p.startsWith('/api/jobs/'))){
      const summary=({id,name,mode,status,book,done,state,elapsed})=>({id,name,mode,status,book,done,state,elapsed})
      if(p==='/api/jobs')return json(200,jobs.map(summary))
      const job=jobs.find(j=>j.id===p.slice('/api/jobs/'.length))
      if(!job)fail(404,'Unknown or expired job.')
      return json(200,summary(job))
    }
    if(get&&p.startsWith('/api/page/')){
      const id=p.slice(10)
      if(!files.has(id))library()
      const file=files.get(id)
      if(file&&regular(file)&&fs.realpathSync(file)===file){
        res.setHeader('Content-Type',file.endsWith('.jpg')?'image/jpeg':'image/png')
        return fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
      }
    }
    if(req.method==='POST'&&p==='/api/series'){
      const title=(url.searchParams.get('title')||'').trim()
      if(!title||title.length>120||/[\x00-\x1f]/.test(title))fail(400,'Enter a series name up to 120 characters.')
      const existing=library().find(s=>s.title.toLowerCase()===title.toLowerCase())
      if(existing)return json(200,existing)
      const id='series-'+idFor(title)
      const base=path.join(books,id)
      if(fs.existsSync(base))fail(409,'Choose another series name.')
      fs.mkdirSync(base)
      for(const folder of ['input','output','corrections'])fs.mkdirSync(path.join(base,folder))
      fs.writeFileSync(path.join(base,'series.json'),JSON.stringify({title,notes:'',glossary:{},approved:{},soundEffects:{}}),{flag:'wx'})
      shelf(base)
      send({created:id})
      return json(201,{id,title,chapters:[]})
    }
    if(req.method==='POST'&&p==='/api/translate')return json(202,await upload(req,url))
    fail(404,'Refresh the library.')
  }catch(e){if(!res.headersSent)json(e.status||500,{error:e.status?e.message:'Check the library and available disk space.'})}
})
server.requestTimeout=600000
server.maxConnections=16
server.on('error',()=>{send({error:'Could not start sharing. Check your network.'});process.exit(1)})
server.listen(local?47836:pairing?47837:0,ip,()=>{
  host=ip+':'+server.address().port
  if(local)return
  if(pairing)return send({ready:'true'})
  const link='http://'+host+'/#'+key
  let qr=''
  try{
    const QR=createRequire(import.meta.url)(path.join(path.dirname(process.execPath),'node_modules/npm/node_modules/qrcode-terminal/vendor/QRCode'))
    const q=new QR(-1,1);q.addData(link);q.make()
    qr=q.modules.map(row=>row.map(v=>v?'1':'0').join('')).join('/')
  }catch{}
  send({link,qr})
})

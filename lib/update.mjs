// Standalone updater. Translation processes keep their offline guard.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import Zip from './adm-zip.cjs'

const repo='ganeshprasadt1de/Raphael-Sensei'
const exe='Raphael-Sensei.exe'
const app=path.dirname(import.meta.dirname)
const version=/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-(alpha|beta|rc)\.(\d{1,6}))?$/
function parts(v){
  const m=version.exec(v)
  if(!m)throw Error('Unsupported application version.')
  return [+m[1],+m[2],+m[3],['alpha','beta','rc',undefined].indexOf(m[4]),+(m[5]||0)]
}
export function compare(a,b){
  const x=parts(a),y=parts(b)
  for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i]
  return 0
}
export function choose(releases,current){
  parts(current)
  const list=releases.filter(r=>!r.draft&&r.tag_name?.startsWith('v')&&version.test(r.tag_name.slice(1)))
    .map(r=>({...r,v:r.tag_name.slice(1)}))
    .filter(r=>compare(r.v,current)>0).sort((a,b)=>compare(b.v,a.v))
  for(const r of list){
    const name='Raphael-Sensei-'+r.tag_name+'-win-x64.zip'
    const asset=r.assets.find(a=>a.name===name&&a.state==='uploaded')
    if(!asset)continue
    if(!/^sha256:[a-f0-9]{64}$/.test(asset.digest)||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>64*1024**2)throw Error('This release has no usable checksum or size.')
    return {version:r.v,size:asset.size,digest:asset.digest,url:'https://github.com/'+repo+'/releases/download/'+r.tag_name+'/'+name}
  }
  return null
}
async function request(url,limit){
  const signal=AbortSignal.timeout(60000)
  for(let i=0;i<5;i++){
    const u=new URL(url)
    if(u.protocol!=='https:'||!['api.github.com','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(u.host))throw Error('Unexpected GitHub download address.')
    const res=await fetch(u,{redirect:'manual',signal,headers:{'User-Agent':'Raphael-Sensei-Updater'}})
    if(res.status>=300&&res.status<400&&res.headers.has('location')){
      url=new URL(res.headers.get('location'),url)
      await res.body?.cancel()
      continue
    }
    if(!res.ok)throw Error('GitHub returned '+res.status+'. Try again later.')
    let size=0
    const chunks=[]
    for await(const buf of res.body){
      size+=buf.length
      if(size>limit)throw Error('GitHub response exceeds the expected size.')
      chunks.push(buf)
    }
    return Buffer.concat(chunks)
  }
  throw Error('Too many download redirects.')
}
export async function check(current){
  return choose(JSON.parse(await request('https://api.github.com/repos/'+repo+'/releases?per_page=100',8*1024**2)),current)
}
const allowed=/^(?:(?:lib|art|fonts)\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*|(?:01_Setup|02_Library|Build|Translate)\.cmd|(?:Desktop|Theme)\.cs|README\.md|Raphael-Sensei\.exe|(?:desktop|library|main|review-setup|setup)\.mjs|(?:assets|package|package-lock|settings\.default)\.json)$/
export function unpack(bytes,release){
  if(bytes.length!==release.size||'sha256:'+createHash('sha256').update(bytes).digest('hex')!==release.digest)throw Error('The update failed verification. Download it again.')
  const files=new Map(),names=new Set()
  let total=0
  for(const entry of new Zip(bytes,{maxSize:128*1024**2}).getEntries()){
    const name=entry.entryName,key=name.toLowerCase()
    if(!allowed.test(name)||names.has(key)||entry.isDirectory||entry.header.flags&1||names.size>=1000||
       /\/(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)||(total+=entry.header.size)>128*1024**2)throw Error('Unexpected file in the release ZIP.')
    names.add(key)
    files.set(name,entry.getData())
  }
  for(const name of [exe,'package.json','desktop.mjs','main.mjs','settings.default.json','01_Setup.cmd']){
    if(!files.get(name)?.length)throw Error('The release ZIP is incomplete.')
  }
  const pkg=JSON.parse(files.get('package.json'))
  if(pkg.name!=='raphael-sensei'||pkg.version!==release.version||files.get(exe).toString('ascii',0,2)!=='MZ')throw Error('The package does not match the release.')
  return files
}
export async function download(release){return unpack(await request(release.url,release.size),release)}

function directory(dir){
  if(!fs.existsSync(dir))fs.mkdirSync(dir)
  if(!fs.lstatSync(dir).isDirectory())throw Error('An application directory is linked or unavailable.')
}
// Stage beside each destination. Preserve originals until restart succeeds.
export async function install(root,files,outer,restart){
  const launcher=outer?path.resolve(root,'..',exe):path.join(root,exe)
  const targets=Array.from(files,([name,data])=>[path.join(root,name),data])
  if(outer)targets.push([launcher,files.get(exe)])
  const work=path.join(root,'.update-'+randomUUID()),changes=[]
  fs.mkdirSync(work,{mode:0o700})
  let retain=false
  try{
    for(const [target,source] of targets){
      directory(path.dirname(target))
      const stat=fs.lstatSync(target,{throwIfNoEntry:false})
      if(stat&&!stat.isFile())throw Error('Cannot replace '+path.basename(target))
      const data=typeof source==='function'?source():source
      if(stat&&stat.size===data.length&&fs.readFileSync(target).equals(data))continue
      const staged=path.join(work,String(changes.length))
      fs.writeFileSync(staged,data,{flag:'wx'})
      changes.push({target,staged,backup:staged+'.old',exists:!!stat})
    }
    for(const item of changes){
      if(item.exists){
        fs.renameSync(item.target,item.backup)
        item.moved=true
      }
      fs.renameSync(item.staged,item.target)
      item.installed=true
    }
    await restart(launcher)
  }catch(error){
    for(const item of changes.reverse()){
      try{
        if(item.installed)fs.unlinkSync(item.target)
        if(item.moved)fs.renameSync(item.backup,item.target)
      }catch{retain=true}
    }
    if(retain)throw Error('Recovery files are in '+work+'. Restore the Windows ZIP before reopening.')
    throw error
  }finally{
    if(!retain)try{fs.rmSync(work,{recursive:true,force:true,maxRetries:3})}catch{ /* A locked backup can be removed later. */ }
  }
}
function launch(file,args=[]){
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd:path.dirname(file),detached:true,stdio:'ignore',windowsHide:false})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
  })
}
async function run(){
  const current=JSON.parse(fs.readFileSync(path.join(app,'package.json'))).version
  const release=await check(current)
  console.log(release?release.version:'current')
  if(!release)return
  const input=createInterface({input:process.stdin})[Symbol.asyncIterator]()
  if((await input.next()).value!=='download')return
  const files=await download(release)
  const outer=process.argv[2]==='outer'
  if(outer&&!['mangalocal','raphael-sensei'].includes(path.basename(app).toLowerCase()))throw Error('Open the launcher inside the installation folder.')
  const parent=process.ppid
  console.log('ready')
  if((await input.next()).value!=='install')return
  for(let i=0;i<300;i++){
    try{process.kill(parent,0)}catch(e){if(e.code==='ESRCH')break;throw e}
    if(i===299)return
    await delay(100)
  }
  try{await install(app,files,outer,file=>launch(file,['--updated']))}
  catch(error){
    const launcher=outer?path.resolve(app,'..',exe):path.join(app,exe)
    await launch(launcher,['--update-failed',error.message.slice(0,400)])
  }
}
if(import.meta.main)run().finally(()=>process.stdin.destroy()).catch(e=>{console.error(e.message==='fetch failed'?'Cannot reach GitHub. Check your internet connection and try again.':e.message);process.exitCode=1})

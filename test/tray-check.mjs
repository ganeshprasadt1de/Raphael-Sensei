// Run with the bundled Windows Node runtime from the application folder.
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

assert.equal(process.platform,'win32')
const portProbe=net.createServer().listen(0,'127.0.0.1')
await once(portProbe,'listening')
const port=String(portProbe.address().port)
portProbe.close()
const dir=fs.mkdtempSync(path.join(tmpdir(),'tray-check-'))
const dest=f=>path.join(dir,f)
try{
 const runtime='runtime/node-v24.24.0-win-x64'
 fs.mkdirSync(dest(runtime),{recursive:true})
 fs.mkdirSync(dest('lib'))
 fs.copyFileSync(path.join(runtime,'node.exe'),dest(runtime+'/node.exe'))
 for(const name of ['app','phone','overlay','reader-context','names','roman','story','shelf']){
   const file='lib/'+name+'.mjs'
   fs.copyFileSync(file,dest(file))
 }
 for(const file of ['fixture.flag','desktop.mjs','lib/extension-update.mjs'])fs.writeFileSync(dest(file),'')
 fs.writeFileSync(dest('settings.json'),'{"preserved":true}')
 fs.writeFileSync(dest('nested.mjs'),`
   import {spawn} from 'node:child_process'
   const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true})
   console.log(child.pid)
 `)
 fs.writeFileSync(dest('port.cjs'),`
   const server=require('node:http').Server.prototype
   const listen=server.listen
   server.listen=function(p,...args){
     return listen.call(this,p===47836?Number(process.env.TRAY_TEST_PORT):p,...args)
   }
 `)
 const exe=dest('TrayChecks.exe')
 execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
  ['/nologo','/target:exe','/main:TrayChecks','/platform:x64','/out:'+exe,'/reference:System.Web.Extensions.dll',
   '/win32icon:art/Raphael.ico','/resource:art/Raphael.jpg,Raphael.jpg','Desktop.cs','Theme.cs',path.resolve('test/TrayChecks.cs')],{stdio:'inherit'})
 execFileSync(exe,[dir],{cwd:dir,stdio:'inherit',timeout:30000,env:{...process.env,TRAY_TEST_PORT:port,NODE_OPTIONS:'--require=./port.cjs'}})
}finally{
 fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
}

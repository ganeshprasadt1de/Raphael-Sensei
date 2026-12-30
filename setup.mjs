import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {selected} from './lib/checks.mjs';
import {ensureFile,plan} from './lib/installation.mjs';
import {canInstallCUDA} from './lib/install-cuda.mjs';
import {readJSON,writeJSON} from './lib/story.mjs';
import {rpg} from './lib/genre.mjs';
const mode=process.argv[2]||'both';
if(!['both','fast','quality'].includes(mode))throw Error('Choose Fast, Quality or both.');
const settings=readJSON('settings.json');
console.log('Checking installed models and runtime archives. Sizes use decimal GB.');
await plan(mode,mode!=='fast'&&canInstallCUDA(settings));
for(const [file,entry] of selected(mode)){
  if(/[\\/]/.test(file)||!entry.url.startsWith('https://huggingface.co/'))throw Error('Unexpected asset path');
  await ensureFile('models/'+file,entry.size,entry.sha256,(part,length)=>
    execFileSync('curl.exe',['-q','-fL','--proto','=https','--proto-redir','=https','--retry','4','--progress-bar',
    ...(length?['-C','-']:[]),'-o',part,entry.url],{stdio:'inherit'}));
}
console.log('Translation and image models verified.');
if(process.argv.includes('--rpg'))await ensureFile(rpg.file,rpg.size,rpg.sha256,(part,length)=>
  execFileSync('curl.exe',['-q','-fL','--proto','=https','--proto-redir','=https','--retry','2',
  ...(length?['-C','-']:[]),'-o',part,rpg.url],{stdio:'inherit'}));

if(mode!=='fast')await import('./review-setup.mjs');
const profile=mode==='both'?(settings.profile==='fast'?'fast':'quality'):mode;
if(settings.profile!==profile)writeJSON('settings.json',{...settings,profile});
import {preferences,refreshHardware} from './lib/device.mjs';
import {localCUDA} from './lib/accelerator.mjs';
refreshHardware({...preferences(settings),localCUDA:localCUDA(settings)});
console.log('Ready. Current mode: '+profile+'.');

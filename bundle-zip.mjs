import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
const name='node_modules/adm-zip'
const {version}=JSON.parse(fs.readFileSync(name+'/package.json'))
if(version!==JSON.parse(fs.readFileSync('package.json')).dependencies['adm-zip'])throw Error('Install the locked dependencies first.')
const license=fs.readFileSync(name+'/LICENSE','utf8').trim()
// Windows updates preserve node_modules. Ship the reader as a single application file.
const code=execFileSync('npm exec --yes --package=esbuild@0.28.2 -- esbuild node_modules/adm-zip/adm-zip.js --bundle --platform=node --format=cjs',{encoding:'utf8',shell:true})
fs.writeFileSync('lib/adm-zip.cjs',('/* adm-zip '+version+' | Regenerate with node bundle-zip.mjs\n'+license+'\n*/\n'+code).replace(/[ \t]+$/gm,''))

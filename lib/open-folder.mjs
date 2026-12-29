import path from 'node:path'
import {shelf} from './shelf.mjs'
import {validBook} from './story.mjs'
const [book,action]=process.argv.slice(2)
if(!validBook(book))throw Error('Select a series.')
const folders=shelf(path.resolve(import.meta.dirname,'../books',book))
if(action==='output'){
  const {exportChapters}=await import('./strips.mjs')
  await exportChapters(folders)
}
console.log(action==='input'?folders.input:folders.output)

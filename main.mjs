import {evidence,alignDialogue,pageNames} from './lib/reader-context.mjs'
import {bubbleRoles} from './lib/characters.mjs'
import {matchHeading} from './lib/catalog.mjs'
import {pageOCR} from './lib/headings.mjs'
import {joinComplements} from './lib/lexicon.mjs'
import {normalizeSurnames} from './lib/surnames.mjs'
import {displayBands} from './lib/display.mjs'
import {consensus,classifyColumns,staggeredColumns,horizontalCaption,classifyMarks} from './lib/reading-consensus.mjs'
import {shelf} from './lib/shelf.mjs'
import {exportChapters} from './lib/strips.mjs'
import {cropReader,trackingWorkers,draftAllocation} from './lib/review-work.mjs'
import {duration} from './lib/duration.mjs'
import {inferTerms,useTerms} from './lib/terms.mjs'
import {Magi,usePortraits} from './lib/magi.mjs'
import {automatic,identity,eligible} from './lib/schedule.mjs'
import {hasMagi,installMagi,prepareCrop} from './lib/install-magi.mjs'
import {shortAddresses,voiceExamples,recoverTurns,linkBatch,resolveSpeakers,characterHistory,localizeAddress,panelOrder,trackPage,connectCast,storedAnchors,applyCast} from './lib/characters.mjs'
import {streamBudget,draftStream} from './lib/draft-stream.mjs'
import {localCUDA,reviewerFile} from './lib/accelerator.mjs'
import {guardReviewOrder} from './lib/continuity.mjs'
import {recoverText,splitBalloons} from './lib/recover-text.mjs'
import {reread,readingVersion} from './lib/reread.mjs'
import {RepairProcess} from './lib/repair-process.mjs'
import {canOverlap,prepareRepair,useRepair} from './lib/prepaint.mjs'
import {inspectEffects,proofEffects} from './lib/effect-review.mjs'
import {captions,motion} from './lib/captions.mjs'
import {margins} from './lib/margins.mjs'
import {editPage} from './lib/editorial.mjs'
import {reading,previous} from './lib/review.mjs'
import './lib/offline.mjs';
import {startSearch,conflictingCover,catalogTerms,creditRows,restoreCredits} from './lib/catalog.mjs'
import {checkAppearance,checkAttribution} from './lib/attribution.mjs';
import {panelRows} from './lib/panels.mjs';
import {ReviewSession} from './lib/session.mjs';
import {png as encodePNG} from './lib/png.mjs';
import {refineLayout} from './lib/layout.mjs';
import {importChapters} from './lib/archive.mjs';
import {cache} from './lib/cache.mjs';
import {joinFragments,columnSplit,verticalEffects} from './lib/regions.mjs';
import {memory,review} from './lib/review.mjs';
import {reviewWithRetry} from './lib/retry.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {execFileSync} from 'node:child_process';
import {makePage,Vision} from './lib/vision.mjs';
import {clean} from './lib/cleanup.mjs';
import {FastWorker} from './lib/fast-worker.mjs'
import {Translator,MODELS,draftProfile,japanese,addressTerms} from './lib/translator.mjs';
import {appName,pageFormat} from './lib/app.mjs';
import {Story,readJSON,writeJSON} from './lib/story.mjs';
import {compose,html,updateLayout} from './lib/compose.mjs';
import {effects} from './lib/effects.mjs';
import {normalizeNames,verify,manifest} from './lib/checks.mjs';

import {configure,probe,reviewLayers,prepareReviewHeader,gpuRoom} from './lib/hardware.mjs'
const root=import.meta.dirname;
const here=(...parts)=>path.join(root,...parts);
const {values:arg,positionals:args}=parseArgs({allowPositionals:true,options:Object.fromEntries(
  ['web-search','no-cast','no-review','join','watch','benchmark','fresh','no-html','no-extra','no-history','cpu','no-lookahead','verify','help','new-only'].map(k=>[k,{type:'boolean'}])
    .concat(['profile','book','library','priority','out','gpu','vision','input','thread-percent'].map(k=>[k,{type:'string'}]))
)});
import {preferences,refreshHardware} from './lib/device.mjs'
const opts=preferences(readJSON(here('settings.json')));
const overlay=process.send&&process.env.RAPHAEL_OVERLAY
const calibration=overlay&&process.env.RAPHAEL_CALIBRATE
let calibrationInfo
if(overlay){
  Object.assign(opts,JSON.parse(overlay))
  if(opts.instant){opts.effects=false;opts.trackCharacters=false}
}
opts.autoEffects ??= true;
const useCatalog=arg['web-search']===true||opts.webSearch===true;
// Keep obsolete preferences out of inference cache keys after upgrades.
for(const key of ['webSearch','chapterSearch','novelContext','novelLibrary'])delete opts[key];
for(const key of ['profile','book','gpu','vision'])if(arg[key])opts[key]=arg[key];
if(arg['no-review']||opts.profile==='fast')opts.review=false;
if(arg.cpu){opts.gpu='cpu';opts.vision='cpu';}
if(arg['no-html'])opts.html=false;
if(arg['no-extra'])opts.effects=false;
if(arg['no-history'])opts.history=false;
if(arg['no-lookahead'])opts.nextPage=false;
if(opts.profile==='fast'){opts.paintExtras=false;opts.nextPage=false;}
const library=arg.library?path.resolve(arg.library):here('books');
const modelDir=here('models');
let folders,input=arg.input?path.resolve(arg.input):path.join(library,opts.book,'input');
const outDir=arg.out?path.resolve(arg.out):path.join(library,opts.book,'output');
const seconds=(t)=>+((performance.now()-t)/1000).toFixed(3);
const valid=f=>/\.(webp|jpe?g|png)$/i.test(f);
const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const fileList=(dir,depth=0)=>fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>collator.compare(a.name,b.name))
 .flatMap(e=>{
   const full=path.join(dir,e.name);if(e.name.startsWith('.'))return [];
   if(e.isDirectory()&&depth<3)return fileList(full,depth+1);
   return e.isFile()&&valid(e.name)?[full]:[];
 });
function inputPages(){
  if(!folders)return fileList(input)
  return [...fileList(input),...fileList(folders.cache)].sort((a,b)=>collator.compare(pageLabel([a]),pageLabel([b])))
}
async function publish(selection){
  if(folders)await exportChapters(folders,selection)
}
function jobs(){
  const sources=args.length?args.flatMap(n=>fs.statSync(n).isDirectory()?fileList(path.resolve(n)):[path.resolve(n)]):inputPages();
  if(!arg.join)return sources.map(f=>[f]);
  return sources.length?[sources]:[];
}
function idFor(files){
  const h=createHash('sha256');for(const f of files){const buf=fs.readFileSync(f);h.update(String(buf.length)+':');h.update(buf);}return h.digest('hex');
}
function nvidia(){
  try{return execFileSync('nvidia-smi',['--query-gpu=name,driver_version,memory.total,memory.free','--format=csv,noheader'],{
    encoding:'utf8',timeout:6000,windowsHide:true}).trim();}catch{return 'nvidia-smi unavailable';}
}
let story,vision,tx,session,search;
function beginSearch(){
  // Share title metadata across browser chapters. Dialogue stays in its own book.
  const catalog=overlay?path.join(library,'catalog-'+createHash('sha256').update(story.title).digest('hex')):story.where
  if(overlay)fs.mkdirSync(catalog,{recursive:true})
  const state=startSearch(catalog,story.title,true,true)
  state.title=story.title
  return state
}
async function trackGroup(group){
  if(!opts.trackCharacters)return;
  if(!hasMagi(modelDir)){console.warn('Missing Magi files. Character tracking unavailable.');return;}
  prepareCrop(modelDir)
  const model=residentTracker||new Magi(modelDir,opts);
  try{
    for(const p of group){
      try{
        p.tracks=await model.extract(story.where,p.id,()=>p.page??makePage(p.files));

      }catch(e){console.warn('Character tracking failed for '+p.label,e.message.slice(0,160));p.trackError=true}
    }
    const before=opts.history?previous(story.boundary?story.runPages:story.pages,group[0].id):[];
    return storedAnchors(before,model,story.where);
  }finally{if(model!==residentTracker)await model.close()}
}
function pageLabel(files){
  const sub=path.relative(input,path.dirname(files[0]));
  const prefix=(!sub||sub.startsWith('..')||path.isAbsolute(sub)||fs.existsSync(path.join(path.dirname(files[0]),'.complete')))?'':sub.replace(/[\\/]/g,'_')+'-';
  return prefix+path.parse(files[0]).name+(files.length>1?'-joined':'');
}
const confirmedSpelling=new Map()
let txProfile,queueSingleChapter,portraitCache,coverQueue,owner,fastQueue=0,layoutFolder,layoutNpu,residentTracker
// Browser requests share one ordered portrait encoder. Drain the queue
// before changing the model or releasing a chapter's source images.
function portraitStream(model,folder){
  let tail=Promise.resolve(),failure
  return {
    push({id,files}){
      tail=tail.then(async()=>{
        if(!failure)await model.extract(folder,id,()=>makePage(files))
      }).catch(e=>{failure=e})
    },
    async finish(){await tail;if(failure)throw failure},
    async stop(){await tail}
  }
}
function warmFast(){
  // Reader batches are short, but share one repair process across a
  // whole chapter. Load it on the first miss while OCR is running.
  if(fastQueue>=4||overlay&&vision.prefetchOCR)warmRepair()
  if(!fastQueue)return
  if(fastQueue>=4&&!(tx instanceof FastWorker)&&!tx.gen&&!arg.watch){
    try{tx=new FastWorker(tx)}catch(e){console.warn('Using local drafts.',e.message)}
  }
  fastQueue=0
}
const recent=[]
let savedCount=0,jobTotal=0;
// An overlay worker disconnects when its entire batch has been retired.
// Let native calls finish, then unwind through the normal resource cleanup.
function checkReader(){
  if(overlay&&!process.connected)throw Error('Reader disconnected.')
}
async function prepare(files,deferStory=false,onSource,onText) {
  const id=idFor(files),label=pageLabel(files);
  console.log('Reading',path.basename(files[0]),files.length>1?' + '+(files.length-1)+' part(s)':'');
  onSource?.({id,files})
  checkReader()
  const times={},start=performance.now(),page=await makePage(files);
  times.image=seconds(start);let t=performance.now();
  const edit=story.edits.get(id),version=readingVersion(edit),grouping=edit?.groupingVersion??(edit?1:2);
  // Overlay books isolate translated dialogue by mode. The source reading
  // is independent of that dialogue and keyed by pixels, assets and options.
  const readingFolder=overlay&&!edit?library:story.where
  const store=!arg.benchmark&&cache(readingFolder,'ocr',[id,'offset-v2',grouping,story.edits.has(id),version,opts.vision,opts.gpuOCR,opts.threshold,opts.instant?'captions-v3':opts.effects,opts.adapter],['comic-text-detector.onnx','encoder_model.onnx','decoder_model.onnx','vocab.txt'].map(f=>'models/'+f));
  let det=store&&store.get();
  if(det?.columnBounds===true&&det.blocks.some(b=>b.staggered))det=null
  const cached=!!det
  let boundsChanged=false
  if(det){
    if(det.blocks.some(b=>!b.extra))onText?.()
    const bytes=Buffer.from(det.seg,'base64');
    det.seg=new Float32Array(bytes.length);
    for(let i=0;i<bytes.length;i++)det.seg[i]=bytes[i]===2?1:bytes[i]===1?.3:0;
    times.ocrCache=seconds(t);
  }else{
    warmFast()
    // Short Fast jobs have no dedicated draft worker. Start the same
    // translator on an OCR miss while the detector initializes.
    if(vision.prefetchOCR&&tx instanceof Translator&&!tx.loading)tx.open().catch(()=>{})
    det=await vision.detect(page);times.detect=seconds(t);t=performance.now();
    det.blocks=joinFragments(det.blocks,page)
    if(opts.instant)det.blocks=det.blocks.filter(b=>{
      if(!b.extra||b.h>=3*b.w&&b.h>=page.height*.12)return true
      if(!horizontalCaption(page,b))return false
      b.horizontalCaption=true
      return true
    })
    det.blocks=det.blocks.flatMap(b=>version===2&&grouping===2?splitBalloons(b,det,columnSplit,page):columnSplit(b,det,true));
    if(version===2&&grouping===2)det.blocks=verticalEffects(det.blocks,page,det);
    if(det.blocks.some(b=>!b.extra))onText?.()
    checkReader()
    await pageOCR(page,det.blocks,vision);await margins(page,det.blocks,vision);
    if(version===2){await reread(page,det,vision);if(grouping===2)await recoverText(page,det,vision);}
    times.ocr=seconds(t);
  }
  // Measure after the primary read and layout recovery on both cache paths.
  if(!edit&&version===2&&!det.columnBounds){
    const adjusted=staggeredColumns(det)
    if(adjusted.length){
      const stamp=performance.now()
      await vision.ocr(page,adjusted.map(([,r])=>r))
      for(const [b,r] of adjusted){
        if(r.truncated||!(r.ocrScore>=.95&&r.ocrScore>b.ocrScore))continue
        delete b.truncated
        Object.assign(b,r)
      }
      boundsChanged=true
      times.columnOCR=seconds(stamp)
    }
  }
  let refined=false
  if(!edit&&version===2&&det.consensus!==5){
    const stamp=performance.now()
    checkReader()
    refined=await consensus(page,det.blocks,vision,det)
    if(refined)times.consensus=seconds(stamp)
  }
  if(!edit&&!det.displayVersion){
    const stamp=performance.now()
    const result=await displayBands(page,vision,det.blocks)
    if(result.length){det.blocks=result;boundsChanged=true}
    det.displayVersion=1
    times.display=seconds(stamp)
  }
  if(store&&(!cached||refined||boundsChanged)){
    t=performance.now()
    const bytes=Buffer.allocUnsafe(det.seg.length)
    for(let i=0;i<bytes.length;i++)bytes[i]=det.seg[i]>.39?2:det.seg[i]>.18?1:0
    store.put({...det,columnBounds:2,consensus:5,seg:bytes.toString('base64')})
    times.cacheWrite=seconds(t)
  }
  if(!edit&&version===2){
    classifyColumns(det.blocks)
    if(!story.reviews.has(id))joinComplements(det.blocks,story.glossary)
  }
  // Bind one catalog result to the chapter, even when OCR was cached.
  if(search?.status==='pending'){
    const lookup=performance.now()
    await search.ready
    times.catalogWait=seconds(lookup)
    console.log('Series search: '+search.status+'.')
  }
  if(coverQueue){
    const queue=coverQueue
    coverQueue=null
    if(conflictingCover(search?.match,det.blocks,page.height)){
      console.warn('Cover credits conflict with the series. Check the archive title.')
      search={status:'conflict',title:story.title}
      owner=story
      story=owner.isolate(queue.map(files=>idFor(files)))
    }
  }
  if(!edit&&search?.match)matchHeading(det.blocks,search.match,page.width,story.glossary)
  if(edit)restoreCredits(det.blocks,edit.blocks)
  if(search?.match?.credits&&!edit){
    const stamp=performance.now()
    await creditRows(page,det.blocks,vision,search.match,[...Object.keys(story.glossary),...story.terms.keys()])
    times.credits=seconds(stamp)
  }
  const current={files,page,det,id,label,times}
  return deferStory?current:applyReading(current)
}
// A prefetched page must not teach the current page names or corrections.
function applyReading(current){
  const {id,det,page}=current
  story.fixes(id,det.blocks);
  if(!story.edits.has(id))classifyMarks(page,det.blocks,story.names,story.glossary)
  for(const b of det.blocks)story.learnReading(b);
  if(!story.reviews.has(id))panelRows(page,det.blocks).forEach((b,i)=>b.order=i);
  det.blocks.sort((a,b)=>a.order-b.order);
  // Use existing visual evidence before grouping dialogue for the text model.
  // Only the geometry crosses modes. Character names and drafts stay local.
  if(!opts.review&&!story.reviews.has(id)&&!arg['no-cast']&&(layoutFolder||opts.trackCharacters)){
    if(portraitCache||hasMagi(modelDir)){
      portraitCache??=new Magi(modelDir,opts)
      const tracks=portraitCache.store(layoutFolder||story.where,id,layoutNpu).get()
      if(tracks?.panels?.length)panelOrder(det.blocks,tracks.panels)
      if(!layoutFolder)current.tracks=tracks
    }
  }
  // Recovered display captions were appended after all dialogue by the detector.
  if(!story.reviews.has(id)){
    for(const caption of det.blocks.filter(b=>b.banner)){
      const from=det.blocks.indexOf(caption)
      const to=det.blocks.findIndex(b=>!b.extra&&b.y>=caption.y+caption.h)
      if(to>=0&&to<from){
        det.blocks.splice(from,1)
        det.blocks.splice(to,0,caption)
        det.blocks.forEach((b,i)=>b.order=i)
      }
    }
  }
  console.log(' ',det.blocks.filter(b=>!b.extra).length,'dialogue blocks,',det.blocks.filter(b=>b.extra).length,'review candidates.');
  return current;
}
async function finish(current,next,bench=false){
  checkReader()
  const {files,page,det,id,label,times}=current;
  const {blocks}=det;
  const history=opts.history?story.history(id,blocks):[];
  const coming=next?.det.blocks.filter(b=>!b.extra&&!b.catalogCredit&&!b.catalogHeading&&b.creditParent==null&&b.jp).slice(0,6).map(b=>b.jp)||[];
  let t=performance.now();
  if(vision.parallelPaint&&!current.drafted&&!current.paint){
    const predicted=blocks.map(b=>({...b,on:!!b.approved||(!b.extra&&/[ぁ-龯]/.test(b.jp)&&!b.truncated&&(!b.disputedNumbers||b.sourceEdited)&&b.ocrScore>=.62)}))
    current.paint=prepareRepair({...current,det:{...det,blocks:predicted}},vision,{...opts,cacheDir:story.where,id},story.fx)
      .catch(e=>{console.warn('Retrying artwork repair.',e.message)})
  }
  if(!current.drafted){
    const context={history,notes:story.notes,next:coming}
    if(opts.profile==='fast'){
      if(opts.history){
        const refs=story.eventReferences(id,blocks)
        if(Object.keys(refs).length)context.eventRefs=refs
      }
      const roles=bubbleRoles(blocks,{...story.spellings,...search?.match?.names,...story.names,...story.glossary})
      if(Object.keys(roles).length)context.roles=roles
    }
    const terms={...addressTerms(blocks,story.spellings),...story.glossary}
    const draft=!bench&&!arg.fresh&&opts.profile==='fast'&&cache(story.where,'translation',
      ['fast-page-v3',txProfile,!!opts.instant,id,blocks,terms,opts.history,context,opts.gpu,opts.adapter],
      ['models/'+MODELS[txProfile]])
    const saved=draft&&draft.get()
    if(saved){
      blocks.splice(0,blocks.length,...saved)
      current.info={model:'Cached draft',profile:opts.profile}
    }else{
      if(blocks.some(b=>!b.extra&&!b.approved&&japanese(b.jp)))warmFast()
      await tx.translate(blocks,terms,opts.history,context)
      // Intentional skips such as standalone punctuation are complete.
      // Keep genuine generation failures eligible for a new translation.
      if(draft&&blocks.every(b=>(b.on&&b.en)||b.extra||b.flags.some(f=>
          f==='Check source'||f==='Uncertain OCR'||f==='Conflicting numeric OCR')))draft.put(blocks)
    }
  }
  times.translate??=seconds(t);t=performance.now();
  let scene;
  if(opts.review){
    // Use full GPU residency only when there is headroom for the desktop.
    // Recheck memory after the draft process exits.
    if(!session){
      const device=probe(opts);
      const layers=await reviewLayers(device,opts,modelDir);
      const threads=vision.parallelPaint?opts.shared:opts.threads;
      console.log('Visual review: '+(layers?device.name+' ('+device.id+')':'CPU')+'.');
      session=new ReviewSession(story.where,layers,threads,reviewerFile(opts),device?.id,opts);
      session.maxTokens=vision.reviewLimit;
    }
    const layers=session.layers;
    const known=new Set(blocks.filter(b=>b.speaker).map(b=>b.index));
    // ReviewSession waits for the model's confirmed history reset.
    // A fixed delay here only stalls the next page.
    checkReader()
    const roles=bubbleRoles(blocks,{...search?.match?.names,...story.names,...story.glossary},current.tracks,current.cast)
    scene=await review(page,blocks,story,id,{...opts,gpuLayers:layers,session,portraitCount:current.cast?.length||0,roles},blocks.some(b=>!b.extra&&/[ぁ-龯]/.test(b.jp))?coming:[]);
    scene.requestedLayers=layers;scene.reviewThreads=session.threads;scene.reviewDevice=session.layers?session.device:'CPU';scene.runtime=reviewerFile(opts);
    guardReviewOrder(blocks,known,story.glossary);
    checkAppearance(page,blocks,scene,known);
    checkAttribution(blocks,scene,known);
  }
  const savedTracks=!opts.review&&opts.trackCharacters&&(Object.hasOwn(current,'tracks')?current.tracks:portraitCache?.store(story.where,id).get())
  if(savedTracks){
    current.tracks=savedTracks
    current.chapter=path.dirname(files[0])
    current.cast=trackPage(current,{...story.names,...story.glossary},search?.match?.names)
    connectCast([current],recent.flatMap(p=>p.cast))
    linkBatch([current],recent)
    scene={cast:[],links:[],summary:'',tracking:'visual'}
    times.track=seconds(t);t=performance.now()
  }
  times.review=seconds(t);t=performance.now();
  const earlier=opts.history?previous(story.boundary?story.runPages:story.pages,id).slice(-80).flatMap(p=>story.dialogue(p)):[];
  editPage(blocks,earlier,story.glossary,reading);
  const names={...story.names,...story.glossary};
  useTerms(blocks,current.hints||[],names)
  shortAddresses(blocks,earlier,names,opts.keepHonorifics)
  for(const b of blocks)localizeAddress(b,names,opts.keepHonorifics);
  if(scene){
    const confirmed=new Set(blocks.filter(b=>story.reviews.get(id)?.some(f=>f.index===b.index&&f.speaker)).map(b=>b.index))
    applyCast(blocks,scene,current.cast,confirmed)
    recoverTurns(current,current.voices||[],confirmed)
    resolveSpeakers(blocks,confirmed,scene)
    if(current.trackError)scene.tracking='failed';
  }
  if(!scene&&!opts.review)resolveSpeakers(blocks,new Set(story.reviews.get(id)?.filter(f=>f.speaker).map(f=>f.index)))
  normalizeNames(blocks,story.glossary,opts.keepHonorifics);
  if(search?.match){
    current.catalogId=search.match.id
    current.references=[]
    current.webTerms=catalogTerms(search.match,blocks,names,story.reviews.get(id),current.references,queueSingleChapter?confirmedSpelling:undefined)
  }
  normalizeSurnames(blocks,names,search?.match?.names,earlier);
  if(opts.history)alignDialogue(blocks,story.references,{...search?.match?.names,...names},earlier,story.spellings)
  effects(blocks,story.fx,opts);
  const cropStats={calls:0,reused:0,skipped:0}
  const effectOptions={...opts,visionEngine:vision,tracks:current.tracks,cropStats,
    session:session&&cropReader(session,cropStats),gpuLayers:session?.layers};
  if(opts.review&&opts.effects){
    const start=performance.now();
    try{await inspectEffects(page,blocks,story,id,effectOptions,motion);}
    catch(e){console.warn('Effect analysis failed',e.message);}
    checkReader()
    await captions(page,blocks,story,id,effectOptions);
    times.effects=seconds(start);t+=performance.now()-start;
  }
  for(const b of blocks)if(b.sound&&b.on&&!b.corrected){b.en=b.literal;b.speaker=''}
  checkReader()
  const ready=current.paint&&await current.paint;
  const bg=useRepair(ready,blocks)||await clean(page,det,vision,bench?opts:{...opts,cacheDir:story.where,id});
  times.cleanup=seconds(t);t=performance.now();
  for(const b of blocks)if(b.margin&&b.on){b.layout=true;b.angle=90;b.style='small';b.box={...b.box,w:b.h,h:b.w-3};}
  updateLayout(blocks,story.reviews.get(id),opts);refineLayout(bg,blocks);
  for(const b of blocks){
    if(b.extra&&b.on&&b.h>2*b.w&&b.en.length<=6&&!b.layout){
      b.angle=90;b.box={x:b.x+b.w/2,y:b.y+b.h/2,w:b.h*.83,h:b.w*.62};b.layout=true
    }
  }
  const fixes=story.edits.get(id);
  const added=fixes?.blocks.filter(b=>b.manual&&b.box&&b.erase&&typeof b.en==='string'&&b.en.length<=900&&Array.isArray(b.flags)).slice(0,80)||[];
  blocks.push(...added);
  const strokes=Array.isArray(fixes?.strokes)?fixes.strokes:[];
  if(opts.review&&opts.effects){
    const start=performance.now();
    checkReader()
    await proofEffects(page,bg,blocks,story,id,effectOptions,strokes);
    scene.cropStats=cropStats;
    times.effects+=seconds(start);t+=performance.now()-start;
  }
  // The reader displays the source directly if there is no translated ink.
  const render=!overlay||blocks.some(b=>b.on&&b.en&&japanese(b.jp))
  const canvas=render&&compose(page,bg,blocks,strokes);
  const name=label.slice(-82)+'-'+id.slice(0,7)+'-'+opts.profile;
  const relative=path.relative(input,path.dirname(files[0]));
  const chapterFolder=relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)?relative:null;
  const proj={chapterFolder,format:pageFormat,groupingVersion:fixes?.groupingVersion??(fixes?1:2),readingVersion:readingVersion(story.edits.get(id)),id,name,book:opts.book,profile:opts.profile,autoEffects:opts.autoEffects,width:page.width,height:page.height,
    blocks,strokes,scene,terms:story.glossary,addTerms:fixes?.addTerms||{},historyLinesUsed:history.length,followingLinesUsed:coming.length,network:useCatalog?'AniList title search, local inference':'no server or external inference',
    ...current.catalogId&&{catalog:{url:'https://anilist.co/manga/'+current.catalogId,names:current.webTerms,references:current.references}},devices:current.info||tx.info||{model:'approved text only'},vision:vision.backends};
  // Compress independent editor layers in parallel. Keep memory bounded on large pages.
  const parallelPNG=!bench&&opts.html&&page.width*page.height<=8e6&&opts.threadBudget>=4&&os.freemem()>2*1024**3;
  const [png,...layers]=!render?[null]:parallelPNG
    ?await Promise.all([canvas,page,bg].map(c=>encodePNG(c,true))):[encodePNG(canvas)];
  times.drawPNG=seconds(t);t=performance.now();
  const target=path.join(outDir,name);
  if(!bench&&!overlay){
    fs.writeFileSync(target+'.png.tmp',png);
    fs.renameSync(target+'.png.tmp',target+'.png');
    if(opts.html)fs.writeFileSync(target+'.html',html(page,bg,proj,layers.map(b=>'data:image/png;base64,'+b.toString('base64'))));
  }
  times.save=seconds(t);
  const total=+Object.values(times).reduce((a,b)=>a+b,0).toFixed(3);
  const report={...times,total};
  const needs=blocks.filter(b=>b.on&&b.flags.length>0).length;
  if(!bench){
    if(!overlay)writeJSON(target+'.json',{...proj,seconds:report,files:files.map(f=>path.basename(f))});
    if(opts.history){
      story.commit(id,blocks,label,scene,path.basename(path.dirname(files[0])),proj.catalog);
      if(!owner&&!overlay)writeJSON(path.join(story.where,'context.json'),{...memory(story.pages),...characterHistory(story.pages)});
    }
    if(process.env.RAPHAEL_DESKTOP)console.log('Page '+(++savedCount)+' of '+jobTotal+' saved. '+needs+(needs===1?' item flagged for review.':' items flagged for review.'));
    else if(!overlay)console.log('Saved',target+'.png',opts.html?'and editable HTML':'');
  }

  console.log(' ',blocks.filter(b=>b.on).length,'lettered,',needs,'marked for review.',JSON.stringify(report));
  if(overlay&&process.connected){
    const saved=opts.history&&evidence(id,blocks)
    // The parent records each page in order. Reflect those same names
    // before translating another page already admitted to this batch.
    if(saved&&story.batchNames)for(const [kana,word] of pageNames(saved))story.spellings[kana]??=word
    process.send({name,png,...saved&&{evidence:saved},
      ...calibration&&{audit:{
        complete:!!current.tracks&&!current.trackError,
        people:(current.tracks?.people||[]).map(({x,y,w,h})=>[x,y,w,h]),
        lines:blocks.map(({jp,en,on,x,y,w,h,speaker,speakerId,addressee})=>[jp,en,on,x,y,w,h,speaker,speakerId,addressee])
      }}})
  }
  return report;
}
function unprocessed(queue){
  const status=new Map(story.pages.map(p=>[p.id,p]));
  return queue.filter(files=>{
    const id=idFor(files),entry=status.get(id);
    if(!entry&&!story.excluded.has(id))return true;
    const base=path.join(outDir,pageLabel(files).slice(-82)+'-'+id.slice(0,7)+'-'+opts.profile);
    if(!fs.existsSync(base+'.png')||!fs.existsSync(base+'.json'))return true;
    if(opts.html&&!fs.existsSync(base+'.html'))return true;
    if(!opts.review)return false;
    try{
      const data=readJSON(base+'.json');
      return data.id!==id||data.scene?.status!=='automatic'||data.scene.subjectCheck==='failed';
    }catch{return true;}
  });
}
function warmRepair(){
  if(!vision.parallelPaint||vision.process||os.freemem()<8*1024**3)return
  try{
    vision.process=new RepairProcess(vision)
    vision.process.warm()
  }catch(e){console.warn('Deferring artwork model startup.',e.message)}
}
async function batch(queue){
  try{await processChapter(queue)}finally{
    fastQueue=0
    if(owner){
      story=owner
      owner=null
      if(story.save){
        story.persist()
        writeJSON(path.join(story.where,'context.json'),{...memory(story.pages),...characterHistory(story.pages)})
      }
    }
  }
}
async function processChapter(queue){
  if(arg['new-only']&&arg.watch)queue=unprocessed(queue);
  if(!queue.length){console.log('Place PNG, JPEG or WebP pages in '+input);return;}
  if(!overlay){confirmedSpelling.clear();recent.length=0}
  coverQueue=queue.every(files=>path.dirname(files[0])===path.dirname(queue[0][0]))?queue:null
  queueSingleChapter=!!coverQueue
  story.refresh();
  if(useCatalog){
    if((!overlay&&!search?.prefetched)||search?.title!==story.title||
       (overlay&&search?.expires<=Date.now()))search=beginSearch()
    search.prefetched=false
    if(search.status!=='pending')console.log('Series search: '+search.status+'.')
  }
  if(arg['no-cast'])story.names={};
  if(opts.review){
    // Exit the draft process before opening the visual model. Bound RAM by
    // both retained mask bytes and page count. Keep a single page for lookahead.
    let cursor=0,pending;
    while(cursor<queue.length||pending){
      const group=[],items=[]
      const trackers=[]
      const phaseStart=performance.now()
      let kept=0,stream,keepRepair=false,painter=Promise.resolve()
      const dir=fs.mkdtempSync(path.join(story.where,'.draft-')),job=path.join(dir,'batch.json');
      try{
        const device=probe(opts)
        const free=device?.free||0
        if(cursor===0&&opts.gpu!=='cpu'&&gpuRoom(device,opts.gpuMemoryPercent)>0)
          prepareReviewHeader(modelDir)
        const draftOpts={...opts};
        const config={modelDir,opts:draftOpts,glossary:story.glossary}
        const parallel={...opts,threads:opts.shared,repairThreads:Math.min(opts.repairThreads,opts.threadBudget-opts.shared)}
        const budget=streamBudget(parallel,free)
        const script=here('lib','draft.mjs')
        if(budget&&(!vision.sessions.decoder_model||vision.opts.ocrThreads<=budget)){
          // Overlap one ordered draft stream with OCR. The two large models
          // never share VRAM. Divide the current CPU budget across workers.
          // Reserve the running OCR pool before assigning new tracking workers.
          const workers=opts.trackCharacters&&opts.overlapTracking!==false&&opts.shared>=4&&hasMagi(modelDir)
            ?trackingWorkers(budget,os.freemem(),queue.length-cursor,vision.sessions.decoder_model?vision.opts.ocrThreads:0,opts):0
          const allocation=draftAllocation(budget,opts.shared,workers,vision.sessions.decoder_model?vision.opts.ocrThreads:0)
          draftOpts.trackingThreads=allocation.tracking
          const slots=Math.min(opts.ocrThreads,allocation.ocr)
          vision.opts={...opts,threads:Math.min(opts.threads,slots),ocrThreads:slots}
          draftOpts.threads=allocation.draft
          writeJSON(job,config)
          const share=overlay&&opts.npuPortraits&&workers===1
          if(residentTracker&&(!share||residentTracker.opts.trackingThreads!==allocation.tracking)){
            await residentTracker.close()
            residentTracker=null
          }
          if(workers){
            prepareCrop(modelDir)
            if(share){
              residentTracker??=new Magi(modelDir,draftOpts)
              trackers.push(portraitStream(residentTracker,story.where))
            }else for(let i=0;i<workers;i++)trackers.push(draftStream(here('lib','track-stream.mjs'),job))
          }
          stream=draftStream(script,job)
        }
        const enqueue=(p,next)=>{
          const {id,det}=p
          const item={blocks:det.blocks,terms:{...addressTerms(det.blocks,story.spellings),...story.glossary},scene:{
            history:opts.history?story.history(id,det.blocks):[],notes:story.notes,
            next:opts.nextPage?next?.det.blocks.filter(b=>!b.extra&&!b.catalogCredit&&!b.catalogHeading&&b.creditParent==null&&b.jp).slice(0,6).map(b=>b.jp):[]
          }}
          items.push(item)
          stream?.push(item)
        }
        // A mask is 4 MiB. Spill excess masks losslessly instead of
        // restarting both large models halfway through an ordinary chapter.
        const maskBudget=(os.freemem()>=10*1024**3?128:64)*1024**2
        let pixelBudget=os.freemem()>8*1024**3?32*1024**2:0
        const groupLimit=Math.min(128,queue.length)
        const seen=new Set()
        let disk=0
        try{const stat=fs.statfsSync(dir);disk=Math.max(0,stat.bavail*stat.bsize-1024**3)}catch{}
        // Tracking needs the source pixels, not OCR output. Give it the
        // source when reading starts, including for single page requests.
        const track=p=>{
          if(trackers.length&&!seen.has(p.id)){
            trackers[seen.size%trackers.length].push({id:p.id,files:p.files})
            seen.add(p.id)
          }
        }
        let warming=false
        const warm=()=>{
          if(stream&&!warming){
            warming=true
            stream.push({warm:true})
          }
        }
        while((pending||cursor<queue.length)&&group.length<groupLimit){
          if(group.length&&(os.freemem()<2*1024**3||kept>=maskBudget&&disk<4*1024**2))break
          if(pending)track(pending)
          const p=pending||await prepare(queue[cursor++],false,track,warm);pending=undefined
          const mask=p.det.seg
          if(kept+mask.byteLength>maskBudget){
            p.maskFile=path.join(dir,group.length+'.mask')
            fs.writeFileSync(p.maskFile,mask)
            disk-=mask.byteLength
            p.det.seg=null
          }else kept+=mask.byteLength
          // Keep small reader batches decoded within a fixed pixel budget.
          const bytes=p.page.width*p.page.height*4
          if(overlay&&bytes<=pixelBudget)pixelBudget-=bytes
          else p.page=null
          if(opts.nextPage&&group.length)enqueue(group.at(-1),p)
          group.push(p)
          if(!opts.nextPage)enqueue(p)
        }
        if(opts.nextPage){
          if(cursor<queue.length)pending=await prepare(queue[cursor++])
          enqueue(group.at(-1),pending)
        }
        // Only retain OCR across browser requests with room for review.
        // The overlay worker exits on idle or a configuration change.
        const start=performance.now()
        const retain=overlay&&budget&&stream&&os.freemem()>=(opts.trackingMinRamGiB??10)*1024**3
        if(!retain)await vision.close()
        let streamed=false,anchors,tracked=false
        if(stream){
          try{
            const finished=stream.finish().then(()=>true,e=>e)
            const results=await Promise.allSettled(trackers.map(t=>t.finish()))
            for(const result of results)if(result.status==='rejected')console.warn('Retrying character recognition.',result.reason.message)
            anchors=await trackGroup(group)
            tracked=true
            const result=await finished
            if(result!==true)throw result
            streamed=true
          }
          catch(e){console.warn('Concurrent draft failed. Retrying in sequence.',e.message)}
        }
        if(!streamed){
          writeJSON(job,{items,...config})
          execFileSync(process.execPath,[script,job],{stdio:'inherit',windowsHide:true})
        }
        const result=readJSON(job)
        if(result.items.length!==group.length)throw Error('Missing draft pages')
        // Count only time still on the critical path after the last OCR.
        const wall=seconds(start)
        const overhead=streamed?0:Math.max(0,wall-result.items.reduce((s,p)=>s+p.elapsed,0))
        if(streamed)console.log('Overlapped draft, total working seconds:',result.items.reduce((s,p)=>s+p.elapsed,0).toFixed(3),'waited:',wall)
        for(const [i,p] of group.entries()){
          const item=result.items[i];p.det.blocks=item.blocks;p.drafted=true;p.info=item.cached?{model:'Cached draft',profile:opts.profile}:result.info;
          p.times.translate=streamed?(i===group.length-1?wall:0):+(item.elapsed+(i===0?overhead:0)).toFixed(3);
        }
        const tracking=performance.now()
        if(!tracked)anchors=await trackGroup(group)
        if(!retain&&residentTracker){await residentTracker.close();residentTracker=null}
        console.log('Prepared',group.length,'pages in',seconds(phaseStart),'sec. Tracking workers:',trackers.length)
        for(const p of group)if(p.tracks){
          if(!story.reviews.has(p.id))panelOrder(p.det.blocks,p.tracks.panels)
          p.cast=trackPage(p,{...story.names,...story.glossary},search?.match?.names)
        }
        connectCast(group,anchors||[])
        const hints=inferTerms(group,{...story.names,...story.glossary})
        for(const p of group){p.hints=hints;p.chapter=path.dirname(p.files[0])}
        linkBatch(group,opts.history?recent:[])
        const voices=voiceExamples(group)
        for(const p of group)p.voices=voices
        group[0].times.track=seconds(tracking)
        const overlap=opts.threadBudget>=6&&canOverlap(parallel,free);
        vision.opts={...vision.opts,repairThreads:overlap?parallel.repairThreads:opts.repairThreads};
        vision.parallelPaint=overlap;
        keepRepair=!!(retain&&overlap)
        if(!keepRepair&&vision.process){await vision.process.close();vision.process=null}
        // Bound runaway generations using the largest page in this group.
        vision.reviewLimit=Math.min(1550,Math.max(512,...group.map(p=>220+72*p.det.blocks.filter(b=>!b.extra).length)))
        const schedule=async p=>{
          const reload=performance.now();
          if(idFor(p.files)!==p.id)throw Error('Source changed during translation. Run again.');
          if(p.maskFile){
            const bytes=fs.readFileSync(p.maskFile)
            p.det.seg=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
            fs.unlinkSync(p.maskFile)
            p.maskFile=null
          }
          p.page??=await makePage(p.files);
          p.scheduled=true
          p.times.reload=seconds(reload);

          if(overlap&&p.page.width*p.page.height<=8e6){
            p.paint=painter.then(()=>prepareRepair(p,vision,{...opts,cacheDir:story.where,id:p.id},story.fx)).catch(e=>{
              console.warn('Background preparation failed. Retrying in sequence.',e.message)
            })
            painter=p.paint.then(()=>{})
          }
        };
        for(const [i,p] of group.entries()){
          if(!p.scheduled)await schedule(p);
          if(overlap&&p.paint){
            const ahead=os.freemem()>8*1024**3?3:1
            for(const q of group.slice(i+1,i+1+ahead)){
              if(!q.scheduled)await schedule(q)
              if(!q.paint)break
            }
          }
          if(idFor(p.files)!==p.id)throw Error('Source changed during translation. Run again.');
          await finish(p,opts.nextPage?(group[i+1]||pending):undefined);
          p.page=null;p.det.seg=null;p.paint=null;
        }
      }finally{await stream?.stop();await Promise.all(trackers.map(t=>t.stop()));await painter;if(!keepRepair){await vision.process?.close();vision.process=null}await session?.close();session=null;fs.rmSync(dir,{recursive:true,force:true})}
    }
    return;
  }
  portraitCache??=opts.trackCharacters&&!arg['no-cast']&&hasMagi(modelDir)?new Magi(modelDir,opts):null
  if(vision.prefetchOCR&&queue.length>1){
    // Start model loading on the first miss. Cached chapters may need neither model.
    fastQueue=queue.length
    let current=await prepare(queue[0])
    for(let i=1;i<queue.length;i++){
      // One OCR operation and one ordered translation at a time.
      // Settle both before releasing the shared inference sessions.
      const [saved,read]=await Promise.allSettled([finish(current),prepare(queue[i],true)])
      if(saved.status==='rejected')throw saved.reason
      if(read.status==='rejected')throw read.reason
      current=applyReading(read.value)
    }
    await finish(current)
    return
  }
  let current=await prepare(queue[0]);
  for(let i=0;i<queue.length;i++){
    let next;
    if(opts.nextPage && queue[i+1])next=await prepare(queue[i+1]);
    await finish(current,next);
    current=null;
    if(queue[i+1])current=next||await prepare(queue[i+1]);
  }
}
async function servePages(){
  const {on}=await import('node:events')
  if(!process.connected)return
  const requests=on(process,'message',{close:['disconnect']})
  // Only one image is prepared ahead. A longer queue lets that overlap
  // continue across more pages without loading extra models.
  const windowSize=vision.prefetchOCR&&os.freemem()>=8*1024**3?4:2
  if(process.env.RAPHAEL_WAIT_READY)process.send({ready:true,prefetchOCR:vision.prefetchOCR,windowSize,npuPortraits:opts.npuPortraits,calibrationInfo})
  for await(const [files] of requests){
    try{
      checkReader()
      if(opts.instant){
        const folder=path.dirname(path.dirname(files[0]))
        const book=path.basename(folder)
        if(path.dirname(folder)!==library||!/^web-[a-f0-9]{32}$/.test(book))throw Error('Invalid reader folder')
        if(book!==opts.book){
          // Reuse model weights only. Reset both linguistic and visual memory.
          await tx.resetChapter()
          recent.length=0
          confirmedSpelling.clear()
          opts.book=book
          story=new Story(library,book,{save:opts.history,reader:true})
        }
      }
      layoutFolder=!opts.review&&/^web-[a-f0-9]{32}$/.test(files.layoutBook)?path.join(library,files.layoutBook):undefined
      layoutNpu=layoutFolder?files.layoutNpu:undefined
      story.references=files.references
      story.spellings=files.spellings
      story.batchNames=!opts.review&&files.length>1&&!!files.spellings&&Number.isFinite(files.ordinal)
      // Start the reader's single draft model alongside OCR. Synchronous
      // image operations must not block token generation on the next page.
      if(vision.prefetchOCR&&tx instanceof Translator)tx=new FastWorker(tx,true)
      await batch(files.map(file=>[file]))
      if(process.connected)process.send({done:true})
    }catch{
      if(process.connected)process.send({error:true})
      break
    }
  }
}
async function monitor(){
  const pending=new Map(),seen=new Map(),archives=new Map();
  console.log('Watching '+input+'. Drop new files there. Ctrl+C quits.');
  // Warm the model once. Do not send images anywhere or poll any URLs.
  if(!opts.review)await tx.open();await vision.session('comic-text-detector');await vision.session('encoder_model');await vision.session('decoder_model');
  for(;;){
    let ready=[];
    for(const entry of fs.readdirSync(input,{withFileTypes:true})){
      if(!entry.isFile()||!/[.](zip|cbz)$/i.test(entry.name))continue;
      const name=entry.name,prior=archives.get(name);
      let s;try{s=fs.statSync(path.join(input,name))}catch{continue}
      const stamp=s.size+'-'+s.mtimeMs;
      if(prior?.stamp!==stamp){archives.set(name,{stamp,time:Date.now()});continue;}
      if(prior.done||Date.now()-prior.time<2000)continue;
      try{importChapters(input,name,undefined,folders?.cache);prior.done=true}
      catch(e){console.warn('Archive pending:',name,e.message);prior.time=Date.now()+28000}
    }
    for(const f of inputPages()){
      let s;try{s=fs.statSync(f);}catch{continue;}
      const stamp=s.size+'-'+s.mtimeMs;
      if(seen.get(f)===stamp||!s.size)continue;
      if(pending.get(f)?.stamp!==stamp){pending.set(f,{stamp,time:Date.now()});continue;}
      if(Date.now()-pending.get(f).time<1000)continue;
      seen.set(f,stamp);pending.delete(f);ready.push([f]);
    }
    for(const f of [...seen.keys()])if(!fs.existsSync(f))seen.delete(f);
    if(ready.length)try{await batch(ready);await publish({mode:opts.profile});}catch(e){console.error('Run stopped. Check input, then retry with the Translate command.',e.message);}
    await wait(450);
  }
}
async function start(){
  if(arg.help){
    console.log('node main.mjs [--profile quality|fast] [--no-cast] [--book series] [--library folder] [--priority high|normal|background] [--fresh] [--cpu] [--join] [--watch] [--benchmark] [--no-html] [--no-extra] [--verify] [files or folders]');
    return;
  }
  if(!['quality','fast'].includes(opts.profile)||!['cpu','auto','cuda','vulkan'].includes(opts.gpu)||!['dml','cpu'].includes(opts.vision))throw Error('Check settings.json mode names.');
  if(arg.watch&&(arg.join||args.length||arg.benchmark))throw Error('Watch uses the input folder. Join and Benchmark are separate runs.');
  console.log(appName+' | '+opts.profile+' | '+opts.book+' | '+os.platform()+' '+os.arch()+' | '+os.cpus()[0].model);
  if(!overlay)console.log(nvidia());
  const bytes=await verify(modelDir,opts.profile,!!arg.verify);
  if(arg.verify&&opts.review&&opts.trackCharacters)await installMagi(modelDir,true);
  if(arg.verify){console.log('Verified',bytes,'model bytes.');return;}
  if(arg['thread-percent'])opts.threadPercent=Number(arg['thread-percent']);
  if(arg.priority){
    if(!['high','normal','background'].includes(arg.priority))throw Error('Choose high, normal or background priority.')
    opts.priority=arg.priority
  }
  story=new Story(library,opts.book,{fresh:arg.fresh||arg.benchmark,save:opts.history&&!arg.benchmark,reader:!!overlay});
  if(useCatalog&&!arg.watch&&!arg.benchmark){
    search=beginSearch()
    search.prefetched=true
  }
  configure(opts);
  opts.localCUDA=localCUDA(opts);
  const hardware=refreshHardware(opts);
  const canTrack=!arg.verify&&!arg['no-cast']&&!arg.cpu&&opts.review&&opts.trackCharacters&&hasMagi(modelDir)
  // The explicit comparison runs in a private worker, independent of the saved preference.
  if(calibration)opts.npuPortraits=true
  if(calibration&&canTrack&&eligible(opts,hardware)){
    calibrationInfo={hardware,opts:{...opts}}
    if(calibration==='npu')calibrationInfo.key=await identity(opts,hardware)
  }
  const portraits=canTrack&&usePortraits(opts,()=>calibration?
    calibration==='npu'&&!!calibrationInfo?.key:automatic(opts,hardware))
  opts.gpuName=hardware.gpu?.name;

  if(!arg.library&&!arg.input&&!arg.out&&!arg.benchmark){
    folders=shelf(story.where)
    input=folders.input
    if(!process.env.RAPHAEL_DESKTOP&&!args.length&&!arg.watch)importChapters(input,undefined,undefined,folders.cache)
  }
  fs.mkdirSync(input,{recursive:true});fs.mkdirSync(outDir,{recursive:true});
  if(path.resolve(outDir)===path.resolve(input))throw Error('Choose a different output folder.');
  const ahead=opts.profile==='fast'&&opts.gpu!=='cpu'&&opts.overlapRepair!==false&&opts.threadBudget>=10&&os.freemem()>=(opts.repairMinRamGiB??6)*1024**3;
  const prefetch=ahead&&opts.overlapDraft!==false&&!arg.benchmark&&opts.vision==='dml'&&opts.threadBudget>=12&&
    opts.localCUDA&&os.freemem()>=(opts.fastMinRamGiB??8)*1024**3&&hardware.freeWithinTargetMiB>=(opts.fastMinVramMiB??6000)
  const slots=prefetch?Math.min(opts.ocrThreads,opts.shared,Math.floor((opts.threadBudget-opts.shared)/2)):0
  // When the draft runs on CUDA, leave more of the existing CPU budget
  // to the repair worker. It processes full resolution tiles on CPU.
  const draftThreads=prefetch&&!opts.instant&&opts.gpuLayers==='auto'&&slots>=6
    ?Math.min(opts.shared,Math.max(4,opts.threadBudget-slots-opts.repairThreads)):opts.shared
  const repair=ahead?Math.min(opts.repairThreads,opts.threadBudget-draftThreads-slots):opts.repairThreads;
  vision=new Vision(modelDir,{...opts,effects:opts.instant||opts.effects,threads:slots||opts.threads,ocrThreads:slots||opts.ocrThreads,repairThreads:repair});
  vision.prefetchOCR=prefetch
  vision.parallelPaint=ahead&&!opts.instant;
  // Choose once per worker. Keep the requested artwork and review mode.
  txProfile=draftProfile(opts,prefetch,hardware,modelDir,manifest)
  const draftOpts=ahead?{...opts,threads:draftThreads}:opts
  tx=new Translator(modelDir,txProfile===opts.profile?draftOpts:
    {...draftOpts,profile:txProfile,instant:false});
  opts.npuPortraits=await portraits
  if(overlay)return servePages()
  if(arg.watch)return monitor();
  let queue=jobs();
  if(arg['new-only']&&!arg.benchmark)queue=unprocessed(queue);
  jobTotal=queue.length;
  if(process.env.RAPHAEL_DESKTOP&&jobTotal)console.log('Translating '+jobTotal+(jobTotal===1?' page in ':' pages in ')+opts.profile+' mode.');
  if(!queue.length&&arg['new-only']){await publish({mode:opts.profile});console.log('No new pages. Choose Reprocess to run saved pages again.');return;}
  if(arg.benchmark){
    if(opts.review){console.log('Benchmark measures the first pass only.');opts.review=false;}
    if(!queue.length)throw Error('Benchmark needs a sample page.');
    const runs=[];
    for(let i=0;i<3;i++){
      console.log(i?'Warm pass '+i:'First pass including model loads');
      const p=await prepare(queue[0]);runs.push(await finish(p,null,true));
    }
    const report={cpu:os.cpus()[0].model,ramGiB:Math.round(os.totalmem()/2**30),nvidia:nvidia(),
      translator:tx.info,vision:vision.backends,first:runs[0],warm:runs.slice(1),warmMean:+((runs[1].total+runs[2].total)/2).toFixed(3)};
    writeJSON(path.join(outDir,'benchmark-'+opts.profile+'.json'),report);
    console.log('Mean warm seconds per image, excluding file write:',report.warmMean);return;
  }
  if(!process.env.RAPHAEL_DESKTOP||!queue.length){await batch(queue);return publish({mode:opts.profile});}
  const chapters=new Map();
  for(const files of queue){
    const key=pageLabel(files).slice(-82).match(/^(.*)-[0-9a-f]{12}-\d{4}$/)?.[1]||'Loose pages';
    if(!chapters.has(key))chapters.set(key,[]);
    chapters.get(key).push(files);
  }
  const clock=path.join(outDir,'chapter-times.json');
  let times={};
  if(fs.existsSync(clock))try{times=readJSON(clock)}catch{}
  for(const [key,items] of chapters){
    const start=performance.now();
    await batch(items);
    await publish({mode:opts.profile,key});
    const ms=Math.round(performance.now()-start);
    const text=duration(ms);
    times[key+' ('+opts.profile+')']={ms,text};
    writeJSON(clock,times);
    console.log('Finished '+key+' in '+text+'.');
  }
}
try{await start();}
catch(e){console.error(appName+':',e.message);if(process.env.MANGA_DEBUG)console.error(e.stack);process.exitCode=1;}
finally{await residentTracker?.close();await portraitCache?.close();await vision?.process?.close();await vision?.close();await tx?.close();}


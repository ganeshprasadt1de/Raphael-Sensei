import {createHash} from 'node:crypto'
import {Tensor,InferenceSession} from 'onnxruntime-node'

// Only transform the exact installed manga OCR BERT export. Read length delimited
// protobuf fields as views so the existing weights stay local and unmodified.
const modelHash='ef7765261e9d1cdc34d89356986c2bbc2a082897f753a89605ae80fdfa61f5e8'
function fields(bytes){
  let i=0
  function uint(){
    let v=0
    for(let shift=0;shift<35;shift+=7){
      const b=bytes[i++]
      v|=(b&127)<<shift
      if(b<128)return v
    }
    throw Error('Unsupported ONNX field')
  }
  const out=[]
  while(i<bytes.length){
    const from=i,tag=uint(),wire=tag&7
    let value
    if(wire===2){
      const len=uint()
      value=bytes.subarray(i,i+len)
      i+=len
    }else if(wire===0)uint()
    else if(wire===5)i+=4
    else if(wire===1)i+=8
    else throw Error('Unexpected ONNX wire type')
    out.push({id:tag>>>3,value,raw:bytes.subarray(from,i)})
  }
  return out
}
function int(v){
  const b=[]
  while(v>=128){b.push((v&127)|128);v>>>=7}
  return Buffer.from([...b,v])
}
const join=Buffer.concat
function field(id,v){
  if(typeof v==='number')return join([int(id*8),int(v)])
  const b=typeof v==='string'?Buffer.from(v):v
  return join([int(id*8+2),int(b.length),b])
}
const first=(a,id)=>a.find(x=>x.id===id).value
function info(name,type,dims){
  const shape=join(dims.map(d=>field(1,field(typeof d==='number'?1:2,d))))
  return join([field(1,name),field(2,field(1,join([field(1,type),field(2,shape)])))])
}
function node(inputs,output,op,...attrs){
  return join([...inputs.map(s=>field(1,s)),field(2,output),field(4,op),...attrs.map(b=>field(5,b))])
}
// Write the graph header and its fields into one output buffer. The weight
// tensors are large, so avoid building two temporary copies of the graph.
function replaceGraph(model,parts){
  const length=parts.reduce((n,part)=>n+part.length,0)
  return join(model.flatMap(x=>x.id===7?[int(7*8+2),int(length),...parts]:[x.raw]))
}

// LaMa receives one 512 x 512 tile. Fixing the batch dimension lets ORT
// fold the Fourier transform shape calculations during initialization.
export function singleTile(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!=='4512adab295ee5a5e02ccd1bdf8d45dccbac88309d9cff1532ffd5de876f02a4')return
  const model=fields(bytes),graph=fields(first(model,7))
  return replaceGraph(model,graph.map(x=>{
    if(x.id!==11&&x.id!==12)return x.raw
    const name=first(fields(x.value),1).toString()
    return field(x.id,info(name,1,[1,name==='mask'?1:3,512,512]))
  }))
}

export function splitDecoder(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!==modelHash)return
  const model=fields(bytes),graph=fields(first(model,7))
  const nodes=graph.filter(x=>x.id===1).map(x=>x.value)
  const weights=graph.filter(x=>x.id===5).map(x=>[first(fields(x.value),8).toString(),x.raw])
  function build(name,list,inputs,outputs){
    const needed=new Set(outputs.map(x=>first(fields(x),1).toString()))
    const keep=[]
    for(let i=list.length-1;i>=0;i--){
      const n=fields(list[i])
      if(!n.some(x=>x.id===2&&needed.has(x.value.toString())))continue
      keep.push(field(1,list[i]))
      for(const x of n)if(x.id===1)needed.add(x.value.toString())
    }
    return replaceGraph(model,[...keep.reverse(),field(2,name),...weights.filter(([k])=>needed.has(k)).map(x=>x[1]),
      ...inputs.map(v=>field(11,v)),...outputs.map(v=>field(12,v))])
  }
  const input=[info('input_ids',7,['batch_size',1]),info('position',7,[1,1])]
  const output=[info('logits',1,['batch_size',1,6144])]
  const image=[],step=[],past=[]
  for(const raw of nodes){
    const n=fields(raw),out=first(n,2).toString()
    if(out.endsWith('/position_embeddings/Gather_output_0')){
      step.push(node([first(n,1).toString(),'position'],out,'Gather'))
    }else if(/\/crossattention\/self\/(key|value)\/Add_output_0$/.test(out)){
      image.push(info(out,1,['batch_size',197,768]))
    }else if(/\/attention\/self\/(key|value)\/Add_output_0$/.test(out)){
      const key='past'+past.length
      past.push([key,out])
      input.push(info(key,1,['batch_size','previous',768]))
      output.push(info(out,1,['batch_size','present',768]))
      step.push(join(n.map(x=>x.id===2?field(2,key+'New'):x.raw)))
      step.push(node([key,key+'New'],out,'Concat',join([field(1,'axis'),field(3,1),field(20,2)])))
    }else if(n.some(x=>x.id===1&&/\/Where_(5|7)_output_0$/.test(x.value.toString()))){
      // At the last token all earlier tokens and all image positions are visible.
      step.push(node([first(n,1).toString()],out,'Identity'))
    }else step.push(raw)
  }
  if(image.length!==4||past.length!==4)throw Error('Unexpected decoder architecture')
  return {past,project:build('imageKeys',nodes,[info('encoder_hidden_states',1,['batch_size',197,768])],image),
    decode:build('nextToken',step,input.concat(image),output)}
}

export async function incremental(bytes,options){
  const parts=splitDecoder(bytes)
  if(!parts)return
  const {past}=parts
  const project=await InferenceSession.create(parts.project,options)
  let decode
  try{decode=await InferenceSession.create(parts.decode,options)}
  catch(e){await project.release();throw e}
  return {
    async release(){await Promise.all([project.release(),decode.release()])},
    async begin(state,n){
      const cache=await project.run({encoder_hidden_states:state})
      for(const [k] of past)cache[k]=new Tensor('float32',new Float32Array(0),[n,0,768])
      let indices=Array.from({length:n},(_,i)=>i)
      return async(alive,k)=>{
        const count=alive.length
        if(count!==indices.length){
          const rows=alive.map(x=>indices.indexOf(x.i))
          for(const [key,t] of Object.entries(cache)){
            const stride=t.data.length/indices.length,compact=new Float32Array(count*stride)
            rows.forEach((v,i)=>compact.set(t.data.subarray(v*stride,(v+1)*stride),i*stride))
            cache[key]=new Tensor('float32',compact,[count,t.dims[1],768])
            t.dispose()
          }
          indices=alive.map(x=>x.i)
        }
        const result=await decode.run({...cache,
          input_ids:new Tensor('int64',BigInt64Array.from(alive,x=>BigInt(x.t.at(-1))),[count,1]),
          position:new Tensor('int64',BigInt64Array.of(BigInt(k-1)),[1,1])})
        for(const [key,out] of past){cache[key].dispose();cache[key]=result[out]}
        return result.logits
      }
    }
  }
}

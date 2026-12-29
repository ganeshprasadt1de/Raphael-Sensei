import {promisify} from 'node:util'
import {crc32,deflate,deflateSync} from 'node:zlib'
export function chunk(tag,data){
 const b=Buffer.allocUnsafe(data.length+12)
 b.writeUInt32BE(data.length);b.write(tag,4,'ascii');data.copy(b,8)
 b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4)
 return b
}
// PNG filter 0. Preserve every channel unless exact comparisons prove redundancy.
const compress=promisify(deflate)
export function png(canvas,parallel=false){
 const {width:w,height:h}=canvas
 const data=canvas.getContext('2d').getImageData(0,0,w,h).data
 let gray=true,opaque=true
 for(let i=0;i<data.length;i+=4){
   if(data[i]!==data[i+1]||data[i]!==data[i+2])gray=false
   if(data[i+3]!==255)opaque=false
   if(!gray&&!opaque)break
 }
 const channels=opaque?(gray?1:3):4
 const buf=Buffer.allocUnsafe(h*(w*channels+1))
 let p=0,q=0
 for(let y=0;y<h;y++){
   buf[q++]=0
   for(let x=0;x<w;x++,p+=4){
     buf[q++]=data[p]
     if(channels>1){buf[q++]=data[p+1];buf[q++]=data[p+2]}
     if(channels===4)buf[q++]=data[p+3]
   }
 }
 const head=Buffer.alloc(13)
 head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=channels===1?0:channels===3?2:6
 const finish=bytes=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',bytes),chunk('IEND',Buffer.alloc(0))])
 return parallel?compress(buf,{level:1}).then(finish):finish(deflateSync(buf,{level:1}))
}

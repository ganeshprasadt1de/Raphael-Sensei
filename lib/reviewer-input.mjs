// Windows reads redirected UTF8 through a 2048 byte CRT buffer.
// A split character can leak into the next /image or /clear command.
// The CLI strips outer whitespace before passing text to the model.
export function frames(line){
 const bytes=Buffer.from(line)
 const size=2048
 if(bytes.length<=size)return [line]
 // Prefer a single write. Shift only the outside whitespace.
 for(let pad=0;pad<size;pad++){
   let i=size-pad
   for(;i<bytes.length;i+=size)if((bytes[i]&0xc0)===0x80)break
   if(i>=bytes.length)return [' '.repeat(pad)+line]
 }
 // Long stretches of three byte characters cannot fit every boundary.
 // Send complete code points in distinct writes without editing the text.
 const parts=[]
 for(let i=0;i<bytes.length;){
   let end=Math.min(i+size,bytes.length)
   while((bytes[end]&0xc0)===0x80)end--
   parts.push(bytes.toString('utf8',i,end))
   i=end
 }
 return parts
}
export function sendCommand(input,line,reject){
 const parts=process.platform==='win32'?frames(line):[line]
 let i=0
 function send(error){
   if(error)return reject(error)
   if(i<parts.length)input.write(parts[i++],send)
 }
 send()
}

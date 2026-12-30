// A chapter ribbon often has small 第 and 話 around large digits,
// then a wider gap and the title. Read both spans in the page OCR batch.
function spans(page,b){
 const {x,y,w,h}=b
 if(b.extra||w<3*h||w>9*h||h<14||h>page.height*.05||!Number.isInteger(w)||!Number.isInteger(h))return
 const px=page.getContext('2d').getImageData(x,y,w,h).data
 const gray=new Uint8Array(w*h)
 let dark=0
 for(let j=0;j<gray.length;j++){
   gray[j]=Math.min(px[4*j],px[4*j+1],px[4*j+2])
   if(gray[j]<120)dark++
 }
 const reverse=dark>gray.length/2
 const gaps=[]
 let start
 for(let col=0;col<w;col++){
   let ink=false
   for(let row=1;row<h-1;row++){
     const v=gray[row*w+col]
     if(reverse?v>110:v<145){ink=true;break}
   }
   if(!ink)start??=col
   else if(start!==undefined){gaps.push([start,col]);start=undefined}
 }
 const gap=gaps.filter(([l,r])=>l>w*.26&&r<w*.68&&r-l>=h*.22).sort(([l,r],[a,b])=>(b-a)-(r-l))[0]
 if(!gap)return
 const before=gaps.filter(([a,z])=>z<gap[0]&&z>h*.25)
 if(before.length<2)return
 const from=before[0][1],to=before.at(-1)[0]
 if(to-from<h*.4||to-from>h*2.7)return
 const cut=Math.floor((gap[0]+gap[1])/2)
 return [{x:x+from,y,w:to-from,h,reverse},{x:x+cut,y,w:w-cut,h,reverse},{x,y,w,h,reverse}]
}
export async function pageOCR(page,blocks,vision){
 const batch=[],headings=[],columns=[]
 for(const b of blocks){
   if(b.readCut){
     const top={...b,h:b.readCut-b.y},bottom={...b,y:b.readCut,h:b.y+b.h-b.readCut}
     batch.push(top,bottom)
     columns.push([b,top,bottom])
     continue
   }
   batch.push(b)
   const parts=spans(page,b)
   if(!parts)continue
   batch.push(...parts)
   headings.push([b,...parts])
 }
 await vision.ocr(page,batch)
 for(const [b,top,bottom] of columns){
   b.jp=top.jp+bottom.jp
   b.ocrScore=Math.min(top.ocrScore,bottom.ocrScore)
   const alternatives=[...(top.ocrAlternatives||[]),...(bottom.ocrAlternatives||[]).map(([prefix,...rest])=>[top.jp+prefix,...rest])]
   if(alternatives.length)b.ocrAlternatives=alternatives
   if(top.truncated||bottom.truncated||!top.jp||!bottom.jp)b.truncated=true
 }
 for(const [b,digits,title,strip] of headings){
   if(b.truncated||digits.truncated||title.truncated||!(digits.ocrScore>=.8&&title.ocrScore>=.85))continue
   if(!/^\d{1,4}$/.test(digits.jp)||!/^[一-龯ぁ-んァ-ヶー]{2,18}$/.test(title.jp))continue
   const raw=[b,strip].map(r=>r.jp.match(/^(?:第|[ぁ-んm])(\d{1,4})(?:話|m)「?(.+)$/)).find(Boolean)
   if(!raw||raw[1]!==digits.jp||!title.jp.split('').some(c=>raw[2].includes(c)))continue
   b.rawOCR??=b.jp
   b.jp='第'+digits.jp+'話'+title.jp
   b.ocrScore=Math.min(digits.ocrScore,title.ocrScore)
   delete b.ocrAlternatives
 }
}

export const sounds={
 'がーん':'BANG','がぁん':'BANG','じー':'STARE...','ぱたん':'SHUT','どくどく':'THUMP THUMP','ぴぃ':'BEEP','ぴっ':'BEEP','えっ':'WHAT?!','ええっ':'WHAT?!','かちゃ':'CLICK','かっちゃ':'CLICK','ぱたんっ':'SHUT','がばっ':'JOLT','がば':'JOLT',
 'ぶん':'SWISH','ぐっ':'CLENCH','ぐっっ':'CLENCH','どくん':'THUMP','ばっ':'WHIP',
 'どさ':'THUD','どさっ':'THUD','どっさっ':'THUD','ばさっ':'FLAP','どしん':'THUD','ごとっ':'THUNK',
 'どき':'THUMP','どきどき':'THUMP THUMP','こんこん':'KNOCK KNOCK','がちゃ':'CLACK','ぴー':'BEEP',
 'ぴぴっ':'BEEP BEEP','ごごご':'RUMBLE','ざー':'SHHH','しーん':'SILENCE',
 'ぎょっ':'GASP','ひく':'TWITCH','ひくっ':'TWITCH','かた':'TAP','かたかた':'TAP TAP',
 'ぷるる':'RING','ぷるるる':'RING','じりり':'RING','がたがた':'RATTLE','はっ':'GASP',
 'ばたん':'SLAM','ぴく':'TWITCH','ぴくっ':'TWITCH','ぱちっ':'SNAP'
}
export function normalizeReading(raw){
 const s=raw.normalize('NFKC').trim().replace(/^[「『]|[」』]$/gu,'').replace(/[.。・!?…\s]+$/u,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
 if(s==='じ'&&/[.…・]{2,}|…/.test(raw))return 'じー'
 if(/^[ぁ-んー]{2,12}$/.test(s))return s.replace(/^(ぷるる|じりり)[るりー]+$/,'$1')
}
// A small, editable vocabulary. Ambiguous sound effects remain off until reviewed.
export function effects(blocks,dict,options){
  if(options.autoEffects===false){
    // Both the speculative paint pass and the final pass need the same mask.
    for(const b of blocks){
      if((b.extra||b.sound)&&!b.corrected&&!b.approved&&!b.manual&&!b.sourceEdited&&!b.layout){
        b.on=false;b.en='';
      }
    }
    return;
  }
  const words={'ピー':'BEEP','ピッ':'BEEP','ピピッ':'BEEP BEEP','ドキ':'THUMP','ドキッ':'THUMP','ドキドキ':'THUMP THUMP','コンコン':'KNOCK KNOCK','カチッ':'CLICK','ガチャ':'CLACK','ガチャン':'CLANG','ドン':'BOOM','ゴゴゴ':'RUMBLE','バン':'BANG','パチパチ':'CLAP CLAP','ザー':'SHHH','しーん':'SILENCE',...dict};
  for(const b of blocks){
    if(!b.extra||b.corrected||b.approved||b.sourceEdited||b.layout||options.effects===false)continue;
    const k=b.jp.normalize('NFKC').replace(/[。!\s.]+$/g,'');
    const kana=normalizeReading(b.jp)
    // A second nearby mark supports a brief motion or typing sound.
    // Keep this decision local to the pair, even when the page repeats the same kana.
    let sound=Object.hasOwn(words,k)?words[k]:undefined
    if(!options.review&&!Object.hasOwn(words,k)&&kana&&
       (/^(じー|ぷるる|じりり|ぴぃ|ぴっ|どくん|どさっ|ぎょっ|ひくっ?|かたかた|ぱたん|ばたん)$/.test(kana)||
        /^(かた|ぶん)$/.test(kana)&&blocks.some(a=>a!==b&&a.extra&&!a.truncated&&a.ocrScore>.94&&
          normalizeReading(a.jp)===kana&&Math.hypot(a.x-b.x,a.y-b.y)<4*Math.max(a.w,b.w,a.h,b.h)))){
      sound=sounds[kana]
      if(kana==='ぶん'||kana==='かた')b.repeatedEffect=true
    }
    if(sound){
      b.en=sound;b.on=!!options.autoEffects&&!b.truncated&&!blocks.some(a=>a!==b&&a.on&&a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y)&&b.ocrScore>(options.review ? .86 : .94)&&b.w>=12;
      if(b.on)b.flags.push('Check effect');
    }
  }
}

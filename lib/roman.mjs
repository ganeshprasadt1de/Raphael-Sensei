const syllables='a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa wo n ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po'.split(' ')
const kana=[...'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ']
export function roman(s){
 let name=''
 for(const ch of s){
   const part=syllables[kana.indexOf(ch)]
   if(!part)return
   name+=part
 }
 return name.charAt(0).toUpperCase()+name.slice(1)
}

import source from '../../src/content/wardrobe/canvas/berry.json' with { type: 'json' }
function grid(l:typeof source.parts.bodice){
  const keys='.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  return {x:l.x,y:l.y,legend:Object.fromEntries(l.palette.map((c,i)=>[keys[i]!,c])),rows:Array.from({length:l.height},(_,y)=>l.indices.slice(y*l.width,(y+1)*l.width).map(i=>keys[i]).join(''))}
}
export const cloudDress={
  name:'云沿短裙',description:'雾青无袖连衣裙，配浅色方领。',poseVersion:source.poseVersion,kind:'dress',
  parts:{bodice:grid(source.parts.bodice),skirt:grid(source.parts.skirt),collar:grid(source.parts.collar),leftSleeve:null,rightSleeve:null,footwear:grid(source.parts.footwear)}
}
for(const l of [cloudDress.parts.bodice,cloudDress.parts.skirt]){
  for(const c of Object.values(l.legend))if(c[0]!>c[1]!*1.3){const r=c[0]!;c[0]=c[1]!;c[1]=Math.round(r*.86);c[2]=Math.round(r*.85)}
}

// Only saved polygon-era garments go through this adapter. AI submissions always use the pixel contract.
import { z } from 'zod'
import {validateGarment as validateOld,type GarmentDesign as Old} from './legacyGarment'
import {garmentDesignSchema,validateGarment,emptyLayer,type PixelLayer} from './garment'
import {garmentPresets} from '../content/wardrobe/presets'
import {pose,type PartId} from '../content/wardrobe/pose'
import blue from '../content/wardrobe/initial-dress.json'
import berry from '../content/wardrobe/berry-dress.json'
import sage from '../content/wardrobe/sage-dress.json'

type OldPart=keyof Old['parts']
const oldPresets=[blue,berry,sage]
type Axis=number[][]
const maps:Record<OldPart,[Axis,Axis]>={
  bodice:[[[40,200],[47,214],[48,216],[50,226],[78,325],[81,341],[82,344],[89,356]],[[66,248],[74,281],[75,284],[82,303],[102,395],[106,399],[113,420]]],
  skirt:[[[17,92],[45,225],[83,329],[112,458]],[[98,384],[106,399],[119,411],[145,583],[194,754]]],
  collar:[[[47,207],[65,276],[83,351]],[[65,242],[73,280],[85,318]]],
  leftSleeve:[[[18,116],[47,215],[48,217],[53,235]],[[68,255],[74,281],[75,284],[134,532]]],
  rightSleeve:[[[77,325],[81,341],[82,344],[110,438]],[[68,255],[74,281],[75,284],[134,536]]],
}
function mapped(v:number,axis:Axis){
  let i=1;while(i<axis.length-1&&v>axis[i]![0]!)i++
  const [a,b]=axis[i-1]!,[c,d]=axis[i]!
  return b!+(v-a!)*(d!-b!)/(c!-a!)
}
function raster(id:OldPart,part:Old['parts'][OldPart]):PixelLayer{
  if(!part.shapes.length)return emptyLayer()
  const [x,y,right,bottom]=pose.allowed[id],width=right-x+1,height=bottom-y+1,buf=new Uint8ClampedArray(width*height*4)
  const [mx,my]=maps[id],xs=Array.from({length:width},(_,i)=>mapped(x+i,mx))
  for(const shape of part.shapes){
    const rgb=[1,3,5].map(i=>parseInt(shape.fill.slice(i,i+2),16)),a=shape.opacity
    if(!a)continue
    for(let row=0;row<height;row++){
      const sy=mapped(y+row,my),cuts:number[]=[]
      for(let i=0;i<shape.points.length;i++){
        const [u,v]=shape.points[i]!,[t,w]=shape.points[(i+1)%shape.points.length]!
        if((v>sy)!==(w>sy))cuts.push(u+(sy-v)*(t-u)/(w-v))
      }
      cuts.sort((a,b)=>a-b)
      for(let i=0;i<cuts.length;i+=2)for(let col=0;col<width;col++){
        if(xs[col]!<cuts[i]!||xs[col]!>=cuts[i+1]!)continue
        const off=(row*width+col)*4,old=buf[off+3]!/255*(1-a),alpha=a+old
        for(let k=0;k<3;k++)buf[off+k]=(rgb[k]!*a+buf[off+k]!*old)/alpha
        buf[off+3]=alpha*255
      }
    }
  }
  const l={...emptyLayer(),x,y,width,height},table=new Map<string,number>([['0,0,0,0',0]])
  for(let i=0;i<buf.length;i+=4){
    const c=Array.from(buf.subarray(i,i+4)) as [number,number,number,number],key=c.join(',')
    let n=table.get(key);if(n===undefined){n=l.palette.length;table.set(key,n);l.palette.push(c)}l.indices.push(n)
  }
  return l
}
const originals=oldPresets.map(p=>Object.fromEntries(Object.entries(p.parts).map(([k,v])=>[k,JSON.stringify(v)])))
export function upgradeSavedGarment(input:unknown){
  if(!input||typeof input!=='object'||!('poseVersion' in input)||input.poseVersion!=='maeve-v2-pose-1')return input
  const old=validateOld(input),parts={footwear:garmentPresets[0]!.design.parts.footwear} as Record<PartId,PixelLayer>
  for(const id of Object.keys(old.parts) as OldPart[]){
    const s=JSON.stringify(old.parts[id]),i=originals.findIndex(p=>p[id]===s)
    parts[id]=i>=0?garmentPresets[i]!.design.parts[id]:raster(id,old.parts[id])
  }
  return validateGarment({...old,poseVersion:pose.version,parts})
}
export const savedGarmentSchema=z.preprocess(upgradeSavedGarment,garmentDesignSchema)

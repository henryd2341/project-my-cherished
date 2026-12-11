import { z } from 'zod'
import { partIds, partNames, pose, type PartId } from '../content/wardrobe/pose'
import { AppError } from './errors'
export const invalidGarment = (text:string):never => { throw new AppError('GARMENT_INVALID',text) }
const byte=z.number().int().min(0).max(255)
export const rgbaSchema=z.tuple([byte,byte,byte,byte])
export const layerSchema=z.object({
  x:byte.max(127),y:byte,width:byte.max(128),height:z.number().int().min(0).max(256),
  palette:z.array(rgbaSchema).min(1).max(32769),indices:z.array(z.number().int().min(0).max(32768)).max(128*256),
}).strict()
export type PixelLayer=z.infer<typeof layerSchema>
export const emptyLayer=():PixelLayer=>({x:0,y:0,width:0,height:0,palette:[[0,0,0,0]],indices:[]})
export const partsSchema=z.object({footwear:layerSchema,bodice:layerSchema,leftSleeve:layerSchema,rightSleeve:layerSchema,skirt:layerSchema,collar:layerSchema}).strict()
export const garmentDesignSchema=z.object({id:z.string().min(1).max(100),revision:z.number().int().positive(),poseVersion:z.literal(pose.version),kind:z.literal('dress'),name:z.string().trim().min(1).max(80),description:z.string().max(2000),parts:partsSchema}).strict()
export type GarmentDesign=z.infer<typeof garmentDesignSchema>
export function alphaAt(l:PixelLayer,x:number,y:number){
  if(x<l.x||y<l.y||x>=l.x+l.width||y>=l.y+l.height)return 0
  return l.palette[l.indices[(y-l.y)*l.width+x-l.x]!]![3]
}
export function validateGarment(input:unknown):GarmentDesign{
  const parsed=garmentDesignSchema.safeParse(input)
  if(!parsed.success)return invalidGarment('服装格式、像素或姿势版本无效：'+parsed.error.issues[0]?.path.join('.'))
  const d=parsed.data
  if(new TextEncoder().encode(JSON.stringify(d)).length>2*1024*1024)return invalidGarment('衣物数据超过 2 MiB。')
  const requireInk=(id:PartId,box:readonly number[],why:string)=>{
    for(let y=box[1]!;y<=box[3]!;y++)for(let x=box[0]!;x<=box[2]!;x++)if(alphaAt(d.parts[id],x,y)!==255)invalidGarment(partNames[id]+'：'+why)
  }
  for(const id of partIds){
    const l=d.parts[id],bad=(why:string)=>invalidGarment(partNames[id]+'：'+why)
    if(l.x+l.width>128||l.y+l.height>256||!!l.width!==!!l.height||l.indices.length!==l.width*l.height||l.palette[0]!.some(c=>c!==0))bad('图层尺寸、索引数或透明色不正确。')
    const [x1,y1,x2,y2]=pose.allowed[id]
    let ink=false
    for(let i=0;i<l.indices.length;i++){
      const c=l.palette[l.indices[i]!];if(!c)return bad('颜色索引超出调色板。')
      if(!c[3])continue
      ink=true;const x=l.x+i%l.width,y=l.y+Math.floor(i/l.width)
      if(x<x1||x>x2||y<y1||y>y2)bad('超出容许区域。')
    }
    if(id==='collar'||id==='bodice'||id==='skirt')requireInk(id,pose.coverage[id],'覆盖不足。')
    if(id==='bodice'||id==='skirt')requireInk(id,pose.seams.waist,'接缝不连续。')
    for(const [side,box] of [['leftSleeve',pose.seams.leftShoulder],['rightSleeve',pose.seams.rightShoulder]] as const)
      if(id==='bodice'||id===side&&ink)requireInk(id,box,'接缝不连续。')
  }
  return d
}

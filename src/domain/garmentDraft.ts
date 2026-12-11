import { z } from 'zod'
import { emptyLayer, invalidGarment, layerSchema, rgbaSchema, garmentDesignSchema, type PixelLayer } from './garment'
import { partIds, type PartId } from '../content/wardrobe/pose'

const glyph=z.string().regex(/^[A-Za-z0-9.]$/)
const grid=z.object({
  x:z.number().int().min(0).max(127),y:z.number().int().min(0).max(255),
  legend:z.record(glyph,rgbaSchema),rows:z.array(z.string().min(1).max(128)).min(1).max(256),
}).strict()
export const draftLayer=z.union([grid,layerSchema,z.null()])
export const draftParts=z.object({footwear:draftLayer.optional(),bodice:draftLayer,skirt:draftLayer,collar:draftLayer,leftSleeve:draftLayer,rightSleeve:draftLayer}).strict()
export const draftSchema=garmentDesignSchema.omit({id:true,revision:true}).extend({parts:draftParts})
export function decodeLayer(l:z.infer<typeof draftLayer>|undefined):PixelLayer{
  if(l==null)return emptyLayer()
  if('indices' in l)return l
  const result=emptyLayer(),codes=new Map([['.',0]])
  for(const [key,color] of Object.entries(l.legend)){
    if(key==='.'){if(color.some(c=>c!==0))return invalidGarment('字符 . 必须是透明色。');continue}
    codes.set(key,result.palette.length);result.palette.push(color)
  }
  const width=l.rows[0]!.length
  for(const row of l.rows){
    if(row.length!==width)return invalidGarment('字符网格每行必须等宽。')
    for(const ch of row){const ix=codes.get(ch);if(ix===undefined)return invalidGarment('未知颜色字符：'+ch);result.indices.push(ix)}
  }
  return {...result,x:l.x,y:l.y,width,height:l.rows.length}
}
export function decodeParts(parts:z.infer<typeof draftParts>){
  return Object.fromEntries(partIds.map(id=>[id,decodeLayer(parts[id])])) as Record<PartId,PixelLayer>
}
export function readDressBlock(text:string):unknown{
  if(new TextEncoder().encode(text).length>2*1024*1024)return invalidGarment('服装响应超过 2 MiB。')
  const raw=text.trim()
  let json=raw
  if(!raw.startsWith('{')){
    const lines=raw.split(/\r?\n/), fences=lines.flatMap((s,i)=>/^\s*`{3}/.test(s)?[i]:[])
    if(fences.length!==2||!/^\s*```json\s*$/i.test(lines[fences[0]!]!)||!/^\s*```\s*$/.test(lines[fences[1]!]!))return invalidGarment('请提供一个完整的 Markdown JSON 代码块或 JSON 对象。')
    json=lines.slice(fences[0]!+1,fences[1]).join('\n')
  }
  try{return JSON.parse(json)}catch{return invalidGarment('服装响应不是完整 JSON；原设计未改变。')}
}

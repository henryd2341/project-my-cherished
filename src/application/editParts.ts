import {z} from 'zod'
import {partIds,partNames,type PartId} from '../content/wardrobe/pose'
import {validateGarment,type GarmentDesign} from '../domain/garment'
import {decodeLayer,draftLayer} from '../domain/garmentDraft'
import {AppError} from '../domain/errors'
export type PartEdit={designId:string;baseRevision:number;selected:PartId[]}
export function replacementSchema(edit:PartEdit){
  if(!edit.selected.length||new Set(edit.selected).size!==edit.selected.length||edit.selected.some(id=>!partIds.includes(id)))throw new AppError('GARMENT_INVALID','请选择要修改的部件。')
  const fields=Object.fromEntries(edit.selected.map(id=>[id,draftLayer]))
  return z.object({designId:z.literal(edit.designId),baseRevision:z.literal(edit.baseRevision),replacements:z.object(fields).strict()}).strict()
}
export function mergeParts(base:GarmentDesign,edit:PartEdit,input:unknown):GarmentDesign{
  const parsed=replacementSchema(edit).safeParse(input)
  if(!parsed.success)throw new AppError('GARMENT_INVALID','修改结果须匹配当前设计、版本和所选部件。')
  if(base.id!==edit.designId||base.revision!==edit.baseRevision)throw new AppError('STALE_REVISION','设计版本已经改变。')
  const parts={...base.parts}
  for(const id of edit.selected)parts[id]=decodeLayer(parsed.data.replacements[id])
  if(edit.selected.every(id=>JSON.stringify(parts[id])===JSON.stringify(base.parts[id])))throw new AppError('GARMENT_INVALID','所选部件没有变化，保留原设计。')
  try{
    const design=validateGarment({...base,revision:base.revision+1,parts})
    // Describe the new cut, not the sleeves or colours of the previous revision.
    design.description=partIds.map(id=>{
      const p=design.parts[id],sleeve=id.endsWith('Sleeve'),counts=new Uint32Array(p.palette.length)
      let end=-1,dominant=0
      p.indices.forEach((ix,i)=>{
        if(!p.palette[ix]![3])return
        end=p.y+Math.floor(i/p.width)
        counts[ix]=counts[ix]!+1
        if(counts[ix]!>counts[dominant]!)dominant=ix
      })
      const colour='#'+p.palette[dominant]!.slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join('')
      const cut=sleeve?(end>=116?'长袖 ':end>=98?'中袖 ':'短袖 '):''
      return partNames[id]+'：'+(end<0?(sleeve?'无袖':'未搭配'):cut+colour)
    }).join('；')
    return design
  }catch(e){if(e instanceof AppError&&e.message.includes('接缝'))throw new AppError(e.code,e.message+'请调整选中部件，或扩大选择后重新生成。');throw e}
}

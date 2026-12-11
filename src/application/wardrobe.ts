import { garmentPresets } from '../content/wardrobe/presets'
import type { Command } from '../domain/state'
import { commit, readGarment } from '../persistence/repository'
import { requireGameWrite, requireLandscape } from './game'
export async function purchasePreset(command: Command, templateId: string, landscape: () => boolean) {
  requireLandscape(landscape())
  const preset=garmentPresets.find(row=>row.design.id===templateId)
  if(!preset || preset.price===0)throw new Error('请选择商店中的正式成衣。')
  return commit(command, current=> {
    requireGameWrite(current,landscape())
    if(current.ownedGarments.includes(templateId))throw new Error('这件成衣已经拥有，不需要重复购买。')
    if(current.money<preset.price)throw new Error(`金币不足，需要 ${preset.price} 币。`)
    return {run:{...current,money:current.money-preset.price,ownedGarments:[...current.ownedGarments,templateId]},garments:[{runId:current.runId,garmentId:templateId,design:preset.design,source:{kind:'preset',templateId}}]}
  })
}
export async function equipGarment(command: Command, garmentId: string, landscape: () => boolean) {
  requireLandscape(landscape())
  await readGarment(command.runId,garmentId)
  return commit(command,current=> {
    requireGameWrite(current,landscape())
    if(!current.ownedGarments.includes(garmentId))throw new Error('只能穿戴已经拥有的成衣。')
    return {run:{...current,equippedGarmentId:garmentId}}
  })
}

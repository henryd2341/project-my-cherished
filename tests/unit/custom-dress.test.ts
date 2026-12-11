import { beforeEach, it, expect, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { requestDress, acceptDress, purchaseDesign } from '../../src/application/customDress'
import { equipGarment } from '../../src/application/wardrobe'
import { captureSave } from '../../src/persistence/saves'
import { closeGameDB, gameDB } from '../../src/persistence/repository'
import { closeSettingsDB, saveAiSettings } from '../../src/persistence/ai-settings'
import { inspectSave, importSave, exportSave } from '../../src/application/saves'
import { contextInput } from '../../src/application/context'
import { stopRequests } from '../../src/ai/requestLifetime'
import { cloudDress } from '../fixtures/custom-dress'
import { protocolEvents, streamResponse } from '../fixtures/ai-streams'
import type { RunState } from '../../src/domain/state'
const cmd = (run?: RunState) => ({ runId: run?.runId ?? crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: run?.revision ?? 0 })
const reply = (body: unknown) => streamResponse(protocolEvents('responses').map(event => event.type === 'response.output_text.delta' ? { ...event, delta: `设计草稿：\n\`\`\`json\n${JSON.stringify(body)}\n\`\`\`` } : event), 8192)
async function ready() {
  const config = { protocol: 'responses', endpointUrl: 'https://model.invalid/dialogue', apiKey: 'fixture-secret', model: 'fixture' }
  await saveAiSettings({ enabled: true, dialogue: config, settlement: { mode: 'inherit' }, clothing: { mode: 'custom', config: { ...config, endpointUrl: 'https://model.invalid/clothing' } } }, 0)
  return createFamily(cmd(), { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }, () => true)
}
beforeEach(async () => { stopRequests(); await closeGameDB(); await closeSettingsDB(); await deleteDB('cherished-game'); await deleteDB('cherished-settings') })
it('服装独立激活、无历史工具；接受→500币原子购入→单独穿戴→完整往返', async () => {
  let run = await ready()
  const original = structuredClone(run)
  const transport = vi.fn<typeof fetch>(async () => reply(cloudDress))
  const candidate = await requestDress(cmd(run), '想给乔斯琳看雾青色方领的新裙子。', () => true, transport)
  expect(transport).toHaveBeenCalledTimes(1)
  expect(String(transport.mock.calls[0]![0])).toContain('/clothing')
  const body = JSON.parse(transport.mock.calls[0]![1]!.body as string)
  expect(body.tools ?? []).toHaveLength(0); expect(JSON.stringify(body)).toContain('想给乔斯琳看')
  let saved = await captureSave(run.runId); run = saved.run
  expect(saved.designs).toEqual([]); expect(run.money).toBe(original.money); expect(run.actionPoints).toBe(original.actionPoints)
  expect(run.contextActivation.narrative).toEqual(original.contextActivation.narrative)
  expect(run.contextActivation.clothing.ordinal).toBe(1)
  await expect(acceptDress(cmd(run),structuredClone(candidate),()=>true)).rejects.toThrow('先预览')
  await expect(purchaseDesign(cmd(run), candidate.design.id, 1, () => true)).rejects.toThrow('当前设计版本')
  run = await acceptDress(cmd(run), candidate, () => true)
  const intent = cmd(run)
  run = await purchaseDesign(intent, candidate.design.id, 1, () => true)
  expect((await purchaseDesign(intent, candidate.design.id, 1, () => true)).revision).toBe(run.revision)
  expect(run.money).toBe(original.money - 500); expect(run.equippedGarmentId).toBe(original.equippedGarmentId)
  await expect(purchaseDesign(cmd(run), candidate.design.id, 1, () => true)).rejects.toThrow('已经购买')
  saved = await captureSave(run.runId)
  const g = saved.garments.find(g => g.source.kind === 'custom')!
  expect(g.design).toEqual(candidate.design); expect(g.garmentId).not.toBe(g.design.id)
  expect(contextInput(saved, 'dialogue', crypto.randomUUID()).view.daughter.currentGarment).not.toContain(cloudDress.name)
  run = await equipGarment(cmd(run), g.garmentId, () => true)
  const portable = await inspectSave(await exportSave(run.runId))
  const branch = await importSave(portable); saved = await captureSave(branch.runId)
  expect(saved.designs[0]!.design).toEqual(candidate.design)
  expect(contextInput(saved, 'dialogue', crypto.randomUUID()).view.daughter.currentGarment).toContain(cloudDress.name)
  expect(branch.money).toBe(original.money - 500)
  portable.designs[0]!.design.parts.skirt.indices[0] = 999
  await expect(importSave(portable)).rejects.toThrow()
})
it('旧设计已接受后，非法图层和主动停止都不覆盖旧设计，也不自动重试', async () => {
  let run = await ready()
  const candidate = await requestDress(cmd(run), '云沿', () => true, async () => reply(cloudDress))
  run = await acceptDress(cmd((await captureSave(run.runId)).run), candidate, () => true)
  const old = await captureSave(run.runId)
  const bad = structuredClone(cloudDress); bad.parts.bodice.x = 110
  const transport = vi.fn<typeof fetch>(async () => reply(bad))
  await expect(requestDress(cmd(run), '另一款', () => true, transport)).rejects.toThrow('衣身')
  run = (await captureSave(run.runId)).run
  await expect(requestDress(cmd(run), '停止', () => true, async () => { stopRequests(run.runId); return reply(cloudDress) })).rejects.toThrow()
  expect(transport).toHaveBeenCalledTimes(1)
  expect((await captureSave(run.runId)).designs).toEqual(old.designs)
})
it('定制购入：不足500币、竖屏、写入失败均无部分扣款，原意图可重试', async () => {
  let run = await ready()
  const candidate = await requestDress(cmd(run), '云沿', () => true, async () => reply(cloudDress))
  run = await acceptDress(cmd((await captureSave(run.runId)).run), candidate, () => true)
  const db = await gameDB(), intent = cmd(run)
  const buy = (landscape = true) => purchaseDesign(intent, candidate.design.id, 1, () => landscape)
  await db.put('runs', { ...run, money: 499 })
  await expect(buy()).rejects.toThrow('金币不足')
  await db.put('runs', run)
  await expect(buy(false)).rejects.toThrow('横屏')
  const before = await captureSave(run.runId), add = IDBObjectStore.prototype.add
  const fail = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function(this: IDBObjectStore, ...args) {
    if (this.name === 'commands') throw new DOMException('测试', 'QuotaExceededError')
    return add.apply(this, args)
  })
  try { await expect(buy()).rejects.toThrow(); expect(await captureSave(run.runId)).toEqual(before) }
  finally { fail.mockRestore() }
  expect((await buy()).money).toBe(run.money - 500)
})
it('复制成衣、只替换选中部件；弃用旧版、独立购入和完整分支恢复', async () => {
  const { copyGarmentToDesign, requestPartEdit } = await import('../../src/application/customDress')
  let run = await ready()
  const original = (await captureSave(run.runId)).garments[0]!, copy = cmd(run)
  run = await copyGarmentToDesign(copy, original.garmentId, () => true)
  const base = (await captureSave(run.runId)).designs[0]!.design
  expect(base.id).not.toBe(original.design.id); expect(base.parts).toEqual(original.design.parts)
  const edit = { designId: base.id, baseRevision: 1, selected: ['collar'] as ('collar'|'leftSleeve')[] }
  const response = { designId: base.id, baseRevision: 1, replacements: { collar: cloudDress.parts.collar } }
  const preview = await requestPartEdit(cmd(run), edit, '改成雾青方领', () => true, async () => reply(response))
  for (const id of ['leftSleeve','rightSleeve','bodice','skirt'] as const) expect(preview.design.parts[id]).toEqual(base.parts[id])
  run = (await captureSave(run.runId)).run
  expect((await captureSave(run.runId)).designs).toHaveLength(1)
  run = await acceptDress(cmd(run), preview, () => true)
  const send = vi.fn<typeof fetch>(async () => reply(response))
  await expect(requestPartEdit(cmd(run), edit, '过期', () => true, send)).rejects.toThrow('版本')
  expect(send).not.toHaveBeenCalled()
  await expect(purchaseDesign(cmd(run), base.id, 1, () => true)).rejects.toThrow()
  run = await purchaseDesign(cmd(run), base.id, 2, () => true)
  expect(run.equippedGarmentId).toBe(original.garmentId); expect(run.money).toBe(2500)
  const portable = await inspectSave(await exportSave(run.runId)), restored = await importSave(portable), saved = await captureSave(restored.runId)
  expect(saved.designs.map(row => row.design.revision)).toEqual([1,2])
  expect(saved.garments.find(g => g.garmentId === original.garmentId)!.design).toEqual(original.design)
  const newId = saved.garments.find(g => g.source.kind === 'custom')!.garmentId
  run = await equipGarment(cmd(restored), newId, () => true)
  expect((await equipGarment(cmd(run), original.garmentId, () => true)).equippedGarmentId).toBe(original.garmentId)
  await expect(importSave({ ...portable, designs: portable.designs.filter(row => row.design.revision === 2) })).rejects.toThrow('缺少前一版本')
})
it('局部修改拒绝旧回复、额外部件、未选替换、停止及未结算写锁，不覆盖设计', async () => {
  const { copyGarmentToDesign, requestPartEdit } = await import('../../src/application/customDress')
  let run = await ready(), copy = cmd(run)
  run = await copyGarmentToDesign(copy, run.equippedGarmentId, () => true)
  const data = await captureSave(run.runId), base = data.designs[0]!.design
  const edit = { designId: base.id, baseRevision: 1, selected: ['collar'] as 'collar'[] }
  const good = { designId: base.id, baseRevision: 1, replacements: { collar: cloudDress.parts.collar } }
  for (const invalid of [{...good,baseRevision:2},{...good,designId:crypto.randomUUID()},{...good,replacements:{...good.replacements,skirt:cloudDress.parts.skirt}},{...good,replacements:{}}]) {
    await expect(requestPartEdit(cmd(run), edit, '改领口', () => true, async () => reply(invalid))).rejects.toThrow('匹配')
    run=(await captureSave(run.runId)).run
  }
  await expect(requestPartEdit(cmd(run), edit, '停止', () => true, async () => { stopRequests(run.runId); return reply(good) })).rejects.toThrow()
  run=(await captureSave(run.runId)).run
  const candidate = await requestPartEdit(cmd(run), edit, '方领', () => true, async () => reply(good))
  run = (await captureSave(run.runId)).run
  await copyGarmentToDesign(cmd(run),run.equippedGarmentId,()=>true)
  await expect(acceptDress(cmd(run), candidate, () => true)).rejects.toThrow('另一页面')
  run = (await captureSave(run.runId)).run
  const send = vi.fn<typeof fetch>(async()=>reply(good))
  await expect(requestPartEdit(cmd(run),edit,'转屏',()=>false,send)).rejects.toThrow('横屏')
  const db=await gameDB(); await db.put('runs',{...run, pendingInteractionId:crypto.randomUUID()})
  await expect(requestPartEdit(cmd(run),edit,'互动',()=>true,send)).rejects.toThrow('未结算')
  expect(send).not.toHaveBeenCalled(); expect(await db.get('designs',[run.runId,base.id,1])).toEqual(data.designs[0])
  expect(await db.get('designs',[run.runId,base.id,2])).toBeUndefined()
})

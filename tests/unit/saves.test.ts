import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool, confirmSchedule, resolveCourse, endMonth } from '../../src/application/month'
import { beginInteraction, chooseEvent, chooseExploration, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { createCheckpoint, listCheckpoints, captureSave, deleteRun } from '../../src/persistence/saves'
import { exportSave, inspectSave, importSave, loadCheckpoint } from '../../src/application/saves'
import { closeGameDB, gameDB, readDraft, readHistory } from '../../src/persistence/repository'
import type { RunState } from '../../src/domain/state'
import { validateSnapshot, checkStructure, saveLimits } from '../../src/domain/save'
import { eventOptions } from '../../src/content/events'
import { purchasePreset, equipGarment } from '../../src/application/wardrobe'
import oldBlue from '../../src/content/wardrobe/initial-dress.json'
import { garmentPresets } from '../../src/content/wardrobe/presets'

const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
const ready=async()=>{let run=await createFamily(command(),{parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''},()=>true);run=await choosePolicy(command(run),'considerate',()=>true);return skipSchool(command(run),()=>true)}
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it('旧格式的本地成衣、检查点与外部存档均可读取，不改写来源或丢失已购改款',async()=>{
  const run=await ready(), db=await gameDB(), original=JSON.parse(await exportSave(run.runId))
  const old=structuredClone(oldBlue), id=crypto.randomUUID(), garmentId=crypto.randomUUID()
  old.id=id;old.name='旧版松绿裙';old.parts.bodice.shapes[0]!.fill='#248845'
  const owned={runId:run.runId,garmentId,source:{kind:'custom' as const,designId:id,revision:1},design:old}
  original.designs.push({runId:run.runId,design:old});original.garments[0].design=oldBlue
  original.garments.push(owned);original.run.ownedGarments.push(garmentId);original.run.equippedGarmentId=garmentId
  const portable=await inspectSave(JSON.stringify(original)), restored=await importSave(portable)
  expect(restored.equippedGarmentId).toBe(garmentId);expect(restored.money).toBe(run.money)
  const copied=(await captureSave(restored.runId)).designs[0]!.design
  expect(copied.id).toBe(id);expect(copied.parts.bodice.palette).toContainEqual([36,136,69,255])
  const row=original.garments[0];await db.put('garments',row)
  const cp=await createCheckpoint(command(run),'旧版蓝裙')
  for(const checkpointId of [undefined,cp.id])
    expect((await captureSave(run.runId,checkpointId)).garments[0]!.design).toEqual(garmentPresets[0]!.design)
  expect((await db.get('garments',[run.runId,row.garmentId]))!.design.poseVersion).toBe(oldBlue.poseVersion)
})

it('删除只清理目标进度，陈旧确认或中途失败不会丢失数据',async()=>{
  let run=await ready()
  run=(await beginInteraction(command(run),'talk_parent',()=>true)).run
  const db=await gameDB(), cp=await createCheckpoint(command(run),'原档'), branch=await loadCheckpoint(cp.id)
  await createCheckpoint(command(branch),'分支')
  await db.put('assets',{runId:run.runId,assetId:'avatar',blob:new Blob(['avatar'])})
  await db.put('designs',{runId:run.runId,design:{...garmentPresets[0]!.design,id:crypto.randomUUID()}})
  const original=await captureSave(run.runId), other=await captureSave(branch.runId)
  await expect(deleteRun(run.runId,run.revision-1)).rejects.toMatchObject({code:'STALE_REVISION'})
  const del=IDBObjectStore.prototype.delete
  const fault=vi.spyOn(IDBObjectStore.prototype,'delete').mockImplementation(function(this:IDBObjectStore,key){
    if(this.name==='commands')throw new DOMException('failed','UnknownError')
    return del.call(this,key)
  })
  await expect(deleteRun(run.runId,run.revision)).rejects.toMatchObject({code:'STORAGE_WRITE_FAILED'})
  fault.mockRestore()
  expect(await captureSave(run.runId)).toEqual(original)
  expect(await listCheckpoints(run.runId)).toHaveLength(1)
  await deleteRun(run.runId,run.revision)
  for(const store of db.objectStoreNames) expect((await db.getAll(store)).every(row=>row.runId!==run.runId)).toBe(true)
  expect(await captureSave(branch.runId)).toEqual(other)
  expect(await listCheckpoints(branch.runId)).toHaveLength(1)
})
it('检查点保留边界；分支重新绑定未结算预览，确认不重领且不改原档',async()=>{
  let run=await ready();run=(await beginInteraction(command(run),'talk_jocelyn',()=>true)).run;run=(await previewInteraction(command(run),run.pendingInteractionId!,()=>true)).run
  const checkpoint=await createCheckpoint(command(run),'交流前'),original=await captureSave(run.runId)
  const branch=await loadCheckpoint(checkpoint.id),draft=(await readDraft(branch.runId,branch.pendingInteractionId!))!
  expect(branch.runId).not.toBe(run.runId);expect(draft.id).not.toBe(run.pendingInteractionId);expect(draft.preview!.runRevision).toBe(branch.revision)
  const done=await confirmInteraction(command(branch),draft.id,draft.preview!.id,()=>true)
  expect(done.run.relationships.jocelyn.affection).toBe(1);expect(await captureSave(run.runId)).toEqual(original)
  expect((await readHistory(branch.runId)).length).toBe(original.history.length+1)
  expect((await loadCheckpoint(checkpoint.id)).relationships.jocelyn.affection).toBe(0)
})
it('放弃原互动清理同进度所有快照，独立分支不串改；不能导出撤销文本',async()=>{
  let run=await ready();run=(await beginInteraction(command(run),'talk_parent',()=>true)).run
  const cp=await createCheckpoint(command(run),'待定'),branch=await loadCheckpoint(cp.id)
  await abandonInteraction(command(run),run.pendingInteractionId!,()=>true)
  const cleared=(await listCheckpoints(run.runId))[0]!
  expect(cleared.revoked).toBe(true);expect((await loadCheckpoint(cp.id)).pendingInteractionId).toBeNull()
  const file=JSON.parse(await exportSave(run.runId,cp.id));expect(file.draft).toBeNull();expect(file.commandReceipts.some((r:any)=>r.result?.interactionId===run.pendingInteractionId)).toBe(false)
  expect((await readDraft(branch.runId,branch.pendingInteractionId!))!.messages.length).toBeGreaterThan(0)
})
it('完整JSON先预览后原子导入；保留正式ID和回执，拒绝坏引用/版本/未知密钥',async()=>{
  const run=await ready(),text=await exportSave(run.runId),parsed=await inspectSave(text)
  expect(await (await gameDB()).count('runs')).toBe(1)
  const branch=await importSave(parsed)
  expect((await readHistory(branch.runId)).map(r=>r.recordId)).toEqual((await readHistory(run.runId)).map(r=>r.recordId))
  expect((await captureSave(branch.runId)).commandReceipts.length).toBe((await captureSave(run.runId)).commandReceipts.length)
  for(const mutate of [(p:any)=>p.schemaVersion=99,(p:any)=>p.apiKey='secret',(p:any)=>p.run.profile.avatarAssetId='https://example.com/a.png',(p:any)=>p.history.push(p.history[0]),(p:any)=>p.run.relationships.jocelyn.sourceIds=[crypto.randomUUID()]]){
    const bad=JSON.parse(text);mutate(bad);await expect(inspectSave(JSON.stringify(bad))).rejects.toThrow()
  }
  expect(await (await gameDB()).count('runs')).toBe(2)
})
it('快照CAS拒绝陈旧标签；导入中途失败不留下半个进度或删除旧档',async()=>{
  const run=await ready(),data=await inspectSave(await exportSave(run.runId)),db=await gameDB()
  await beginInteraction(command(run),'talk_parent',()=>true)
  await expect(createCheckpoint(command(run),'旧页面')).rejects.toMatchObject({code:'STALE_REVISION'})
  const before=await db.getAll('runs'),add=IDBObjectStore.prototype.add
  const fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='garments')throw new DOMException('full','QuotaExceededError');return add.apply(this,args)})
  await expect(importSave(data)).rejects.toMatchObject({code:'STORAGE_FULL'});fail.mockRestore()
  expect(await db.getAll('runs')).toEqual(before);expect(await db.count('history')).toBe(data.history.length)
  expect((await importSave(data)).runId).not.toBe(run.runId)
})
async function finish(run:RunState) {
  run=(await previewInteraction(command(run),run.pendingInteractionId!,()=>true)).run
  const draft=(await readDraft(run.runId,run.pendingInteractionId!))!
  return (await confirmInteraction(command(run),draft.id,draft.preview!.id,()=>true)).run
}
async function node(run:RunState,id:string,choice:string) {
  run=(await beginInteraction(command(run),id,()=>true)).run
  run=(await chooseEvent(command(run),run.pendingInteractionId!,choice,()=>true)).run
  return finish(run)
}
async function next(run:RunState) {
  run=await endMonth(command(run),()=>true)
  if(run.phase==='review')return run
  run=await choosePolicy(command(run),'considerate',()=>true);return skipSchool(command(run),()=>true)
}
it('半年回顾读回课程中途：收入学费不重算、方针与游标不丢；后续记录不混入',async()=>{
  let run=await createFamily(command(),{parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''},()=>true)
  run=await choosePolicy(command(run),'curious',()=>true);run=await confirmSchedule(command(run),['painting','rest','painting'],()=>true);run=await resolveCourse(command(run),0,()=>true)
  const cp=await createCheckpoint(command(run),'课间'),before=await captureSave(run.runId)
  run=await resolveCourse(command(run),1,()=>true);run=await resolveCourse(command(run),2,()=>true)
  for(let i=0;i<6;i++)run=await next(run)
  expect(run.phase).toBe('review')
  const restored=await loadCheckpoint(cp.id)
  expect(restored.monthPlan).toEqual(before.run.monthPlan);expect(restored.money).toBe(before.run.money);expect(restored.policy).toBe('curious')
  expect((await captureSave(restored.runId)).history.map(r=>r.recordId)).toEqual(before.history.map(r=>r.recordId))
  const progressed=await resolveCourse(command(restored),1,()=>true);expect(progressed.monthPlan!.nextSlotIndex).toBe(2);expect(progressed.money).toBe(restored.money)
  expect((await (await gameDB()).get('runs',run.runId))!.phase).toBe('review')
})
it('双链 mixed 终态、六个月经历/事实/游标/衣物/全部回执完整往返',async()=>{
  let run=await ready();run=await purchasePreset(command(run),'berry-dress',()=>true);run=await equipGarment(command(run),'berry-dress',()=>true)
  run=await node(run,'event_a1','a1_dismantle');run=await node(run,'event_b1','b1_conditions');run=await next(run)
  run=await node(run,'event_a2','exit');run=await node(run,'event_b2','b2_both');run=await next(run)
  run=await node(run,'event_b3','b3_stop')
  run=(await beginInteraction(command(run),'explore_river',()=>true)).run;run=(await chooseExploration(command(run),run.pendingInteractionId!,'observe_plants',()=>true)).run;run=await finish(run)
  for(let i=0;i<4;i++)run=await next(run)
  const original=await captureSave(run.runId),copy=await importSave(await inspectSave(await exportSave(run.runId))),actual=await captureSave(copy.runId)
  const normalize=(value:unknown)=>JSON.parse(JSON.stringify(value).replaceAll(copy.runId,run.runId))
  expect({...normalize(actual),run:{...normalize(actual.run),savedAt:run.savedAt}}).toEqual(original)
  expect(copy.chains.windmill.status).toBe('exited');expect(copy.chains.exchange.status).toBe('completed');expect(copy.explorationCursor).toBe(1)
})
it.each(['talk_parent','talk_hudson','work_market','explore_river','event_a1','event_b1'])('%s 固定候选按规则重算，不信任文件增量；恢复确认仅一次',async id=>{
  let run=await ready();run=(await beginInteraction(command(run),id,()=>true)).run
  if(id==='explore_river')run=(await chooseExploration(command(run),run.pendingInteractionId!,'observe_plants',()=>true)).run
  if(id.startsWith('event_'))run=(await chooseEvent(command(run),run.pendingInteractionId!,eventOptions(run,id as 'event_a1'|'event_b1')[0]!.id,()=>true)).run
  run=(await previewInteraction(command(run),run.pendingInteractionId!,()=>true)).run
  const file=JSON.parse(await exportSave(run.runId)),expected=file.draft.preview.change
  file.draft.preview.summary='伪造奖励';file.draft.preview.facts[0].text='伪造事实'
  const inspected=await inspectSave(JSON.stringify(file));expect(inspected.draft!.preview!.summary).not.toBe('伪造奖励')
  expect(inspected.draft!.preview!.id).toBe(file.draft.preview.id)
  const copy=await importSave(inspected),draft=(await readDraft(copy.runId,copy.pendingInteractionId!))!
  expect(draft.preview!.change).toEqual(expected)
  const receipt=(await captureSave(copy.runId)).commandReceipts.find(r=>r.result?.kind==='preview')!
  expect(receipt.result).toEqual({kind:'preview',interactionId:draft.id,candidateId:draft.preview!.id})
  expect((await previewInteraction({runId:copy.runId,commandId:receipt.commandId,expectedRevision:0},draft.id,()=>true)).result).toEqual(receipt.result)
  const intent=command(copy),done=await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)
  expect((await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).run).toEqual(done.run)
})
it('预占/阶段/节点/消息/事实/资源/衣物来源损坏拒绝；导出同样拒绝超限，不截断',async()=>{
  let run=await node(await ready(),'event_b1','b1_voluntary');run=(await beginInteraction(command(run),'talk_parent',()=>true)).run
  const text=await exportSave(run.runId)
  for(const mutate of [
    (p:any)=>p.draft.reservation.actionPoints=6,(p:any)=>p.draft.startContext.monthIndex=2,(p:any)=>p.run.phase='review',
    (p:any)=>p.run.chains.exchange.submitted[0].nodeId='event_b2',(p:any)=>p.history.find((r:any)=>r.kind==='interaction').messages[1].id=p.history.find((r:any)=>r.kind==='interaction').messages[0].id,
    (p:any)=>p.facts[0].sourceMessageIds=[crypto.randomUUID()],(p:any)=>p.garments[0].source.templateId='bogus',
    (p:any)=>p.assets=[{runId:run.runId,assetId:crypto.randomUUID(),mime:'image/svg+xml',base64:btoa('<svg/>')}],
    (p:any)=>p.assets=[{runId:run.runId,assetId:crypto.randomUUID(),mime:'image/png',base64:'https://example.com/x.png'}],
  ]){const bad=JSON.parse(text);mutate(bad);await expect(inspectSave(JSON.stringify(bad))).rejects.toThrow()}
  let nested:any={};for(let i=0;i<41;i++)nested={a:nested};expect(()=>checkStructure(nested)).toThrow('嵌套')
  const data=await captureSave(run.runId);data.history.push(...Array.from({length:saveLimits.array},()=>data.history[0]!));expect(()=>validateSnapshot(data)).toThrow('预算')
  await (await gameDB()).put('runs',{...run,ownedGarments:['missing'],equippedGarmentId:'missing'})
  await expect(exportSave(run.runId)).rejects.toThrow('成衣')
})
it('撤销与检查点清理同事务，写失败保留当前草稿和检查点；过期已读快照不能竞态复活',async()=>{
  let run=await ready();run=(await beginInteraction(command(run),'talk_parent',()=>true)).run
  const cp=await createCheckpoint(command(run),'待定'),db=await gameDB(),put=IDBObjectStore.prototype.put
  const fail=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='checkpoints')throw new DOMException('full','QuotaExceededError');return put.apply(this,args)})
  await expect(abandonInteraction(command(run),run.pendingInteractionId!,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'});fail.mockRestore()
  expect(await db.get('checkpoints',cp.id)).toEqual(cp);expect((await db.get('runs',run.runId))!.pendingInteractionId).toBe(run.pendingInteractionId)
  const {writeBranch}=await import('../../src/persistence/saves')
  await abandonInteraction(command(run),run.pendingInteractionId!,()=>true)
  await expect(writeBranch(cp.snapshot,cp)).rejects.toMatchObject({code:'STALE_REVISION'})
})
it('无小槽位限制；导出只读事务不会拼接并发写的半新状态',async()=>{
  const run=await ready()
  for(let i=0;i<25;i++)await createCheckpoint(command(run),`检查点 ${i+1}`)
  expect(await listCheckpoints(run.runId)).toHaveLength(25)
  const [captured,changed]=await Promise.all([captureSave(run.runId),beginInteraction(command(run),'talk_parent',()=>true)])
  expect(captured.run).toEqual(run);expect(captured.draft).toBeNull();expect(captured.commandReceipts.every(r=>r.revision<=run.revision)).toBe(true)
  expect((await captureSave(changed.run.runId)).draft!.id).toBe(changed.run.pendingInteractionId)
})
it('100 MiB 文件边界：恰好上限可读，多一字节拒绝；导出超限也拒绝且不截断',async()=>{
  const run=await ready(),text=await exportSave(run.runId),bytes=new TextEncoder().encode(text).length
  await expect(inspectSave(text+' '.repeat(saveLimits.bytes-bytes))).resolves.toMatchObject({schemaVersion:1})
  await expect(inspectSave(text+' '.repeat(saveLimits.bytes-bytes+1))).rejects.toThrow('100 MiB')
  const db=await gameDB(),history=(await readHistory(run.runId))[0]!,big={...history,text:'a'.repeat(saveLimits.bytes)}
  await db.put('history',big);await expect(exportSave(run.runId)).rejects.toThrow('100 MiB')
  expect((await db.get('history',[run.runId,history.recordId]))!.text.length).toBe(saveLimits.bytes)
},60_000)
it('资产数组 50000/50001 同一预算；成衣实例ID不必等于预制来源ID',async()=>{
  const run=await ready(),db=await gameDB(),old=(await db.getAll('garments'))[0]!,garmentId=crypto.randomUUID()
  await db.delete('garments',[run.runId,old.garmentId]);await db.put('garments',{...old,garmentId,design:{...old.design,name:'测试独立成衣'}})
  await db.put('runs',{...run,ownedGarments:[garmentId],equippedGarmentId:garmentId})
  const copy=await importSave(await inspectSave(await exportSave(run.runId)))
  expect(copy.equippedGarmentId).toBe(garmentId);expect((await captureSave(copy.runId)).garments[0]!.source).toEqual(old.source)
  expect((await captureSave(copy.runId)).garments[0]!.design.name).toBe('测试独立成衣')
  const snapshot=await captureSave(run.runId)
  snapshot.assets=Array.from({length:50_000},()=>({runId:run.runId,assetId:crypto.randomUUID(),blob:new Blob(['fixture'],{type:'image/png'})}))
  expect(()=>validateSnapshot(snapshot)).not.toThrow()
  snapshot.assets.push({runId:run.runId,assetId:crypto.randomUUID(),blob:new Blob()})
  expect(()=>validateSnapshot(snapshot)).toThrow('资源数组')
  for(const asset of snapshot.assets)await db.put('assets',asset)
  await expect(exportSave(run.runId)).rejects.toThrow('资源数组')
},60_000)
it('六个月长对话预算：50,000 正式消息可完整导出再导入，多一条拒绝',async()=>{
  let run=await ready()
  for(let i=0;i<6;i++){run=(await beginInteraction(command(run),'talk_parent',()=>true)).run;run=await finish(run);run=await next(run)}
  const db=await gameDB(),records=(await readHistory(run.runId)).filter(r=>r.kind==='interaction'),originalCount=records.reduce((n,r)=>n+r.messages.length,0)
  const first=records[0]!
  first.messages.push(...Array.from({length:50_000-originalCount},(_,i)=>({id:crypto.randomUUID(),role:'assistant' as const,speakerId:'daughter' as const,speakerName:'梅芙',text:`长对话 ${i}`,modelNo:run.lastMessageNo!+i+1,createdAt:0})))
  await db.put('runs',{...run,lastMessageNo:run.lastMessageNo!+50_000-originalCount})
  first.text=first.messages.map(m=>`${m.speakerName}：${m.text}`).join('\n');await db.put('history',first)
  const started=performance.now(),text=await exportSave(run.runId),copy=await importSave(await inspectSave(text))
  const restored=await readHistory(copy.runId);expect(restored.reduce((n,r)=>n+(r.kind==='interaction'?r.messages.length:0),0)).toBe(50_000)
  console.info(`save-budget: 50000 messages, ${new TextEncoder().encode(text).length} bytes, roundtrip ${Math.round(performance.now()-started)} ms`)
  const last=records.at(-1)!;last.messages.push({...last.messages[0]!,id:crypto.randomUUID()});last.text=last.messages.map(m=>`${m.speakerName}：${m.text}`).join('\n');await db.put('history',last)
  await expect(exportSave(run.runId)).rejects.toThrow('50,000')
},60_000)

import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool } from '../../src/application/month'
import { beginInteraction, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { closeGameDB, gameDB, readLatestRun, readDraft, readHistory, readFacts } from '../../src/persistence/repository'
import type { RunState } from '../../src/domain/state'

const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
async function ready(stress=0,painting=30){let run=await createFamily(command(),profile,()=>true);run=await choosePolicy(command(run),'considerate',()=>true);run=await skipSchool(command(run),()=>true);run={...run,daughter:{...run.daughter,stress,specialties:{...run.daughter.specialties,painting}}};await (await gameDB()).put('runs',run);return run}
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})
it.each([['work_market','market',200],['work_library','academy',200],['work_sketch','windmill_square',300]] as const)('%s完整工作复用预占/预览/确认，只有工资与固定压力',async(id,location,pay)=>{
  const before=await ready(),started=await beginInteraction(command(before),id,()=>true)
  expect(started.run.money).toBe(before.money);expect(started.run.actionPoints).toBe(6);expect(started.run.daughter).toEqual(before.daughter)
  let draft=(await readDraft(before.runId,started.run.pendingInteractionId!))!;expect(draft.locationId).toBe(location);expect(draft.playerRole).toBe('daughter');expect(draft.participantIds).toEqual(['daughter']);expect(draft.messages.length).toBeGreaterThanOrEqual(8)
  const proposed=await previewInteraction(command(started.run),draft.id,()=>true);draft=(await readDraft(before.runId,draft.id))!;expect(proposed.run.money).toBe(before.money);expect(await readFacts(before.runId)).toHaveLength(0)
  expect(draft.preview!.change).toMatchObject({target:'money',before:3000,delta:pay,after:3000+pay,stress:{before:0,delta:5,after:5}})
  const intent=command(proposed.run),done=await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)
  expect(done.run.money).toBe(before.money+pay);expect(done.run.actionPoints).toBe(5);expect(done.run.daughter).toEqual({...before.daughter,stress:5});expect(done.run.inventory).toEqual(before.inventory);expect(done.run.relationships).toEqual(before.relationships);expect(done.run.profile).toEqual(before.profile)
  await closeGameDB();expect(await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).toEqual(done)
  const record=(await readHistory(before.runId)).at(-1)!;expect(record.kind).toBe('interaction');if(record.kind!=='interaction')throw new Error('missing record')
  expect(record.messages).toEqual(draft.messages);expect(record.settlement).toEqual(draft.preview);expect((await readFacts(before.runId))[0]).toMatchObject({knownBy:['daughter'],sourceRecordId:record.recordId});expect(await readDraft(before.runId,draft.id)).toBeUndefined()
})
it.each([[69,200],[70,160],[89,160],[90,120],[99,120],[100,120]])('起始压力%s：报酬%s，结束压力只加5并夹紧',async(stress,pay)=>{
  const before=await ready(stress),started=await beginInteraction(command(before),'work_library',()=>true)
  const proposed=await previewInteraction(command(started.run),started.run.pendingInteractionId!,()=>true);const draft=(await readDraft(before.runId,started.run.pendingInteractionId!))!
  const done=await confirmInteraction(command(proposed.run),draft.id,draft.preview!.id,()=>true)
  expect(done.run.money-before.money).toBe(pay);expect(done.run.daughter.stress).toBe(Math.min(100,stress+5))
})
it('速写29拒绝、30开放；高压300×0.6=180且不套体贴关系加成',async()=>{
  let run=await ready(90,29);await expect(beginInteraction(command(run),'work_sketch',()=>true)).rejects.toMatchObject({code:'ACTIVITY_LOCKED'})
  expect(await readLatestRun()).toEqual(run);run={...run,daughter:{...run.daughter,specialties:{...run.daughter.specialties,painting:30}}};await (await gameDB()).put('runs',run)
  const start=await beginInteraction(command(run),'work_sketch',()=>true),preview=await previewInteraction(command(start.run),start.run.pendingInteractionId!,()=>true),draft=(await readDraft(run.runId,start.run.pendingInteractionId!))!
  const end=await confirmInteraction(command(preview.run),draft.id,draft.preview!.id,()=>true);expect(end.run.money).toBe(run.money+180);expect(end.run.relationships).toEqual(run.relationships)
})
it('放弃/刷新不领工资，资源和竖屏门禁不能绕过',async()=>{
  let run=await ready(70),start=await beginInteraction(command(run),'work_market',()=>true),p=await previewInteraction(command(start.run),start.run.pendingInteractionId!,()=>true)
  await closeGameDB();expect((await readDraft(run.runId,start.run.pendingInteractionId!))?.preview?.change).toMatchObject({target:'money',delta:160})
  run=(await abandonInteraction(command(p.run),start.run.pendingInteractionId!,()=>true)).run;expect(run.money).toBe(3000);expect(run.actionPoints).toBe(6);expect(run.daughter.stress).toBe(70);expect(await readFacts(run.runId)).toHaveLength(0)
  await expect(beginInteraction(command(run),'work_market',()=>false)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  run={...run,actionPoints:0};await (await gameDB()).put('runs',run);await expect(beginInteraction(command(run),'work_market',()=>true)).rejects.toMatchObject({code:'INSUFFICIENT_ACTION_POINTS'})
})
it('正式确认失败整体回滚，恢复原预览，重试只发一次工资；旧页拒绝',async()=>{
  const before=await ready(),start=await beginInteraction(command(before),'work_market',()=>true),proposed=await previewInteraction(command(start.run),start.run.pendingInteractionId!,()=>true),draft=(await readDraft(before.runId,start.run.pendingInteractionId!))!,intent=command(proposed.run)
  const add=IDBObjectStore.prototype.add,spy=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='facts')throw new DOMException('quota','QuotaExceededError');return add.apply(this,args)})
  await expect(confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'});expect(await readLatestRun()).toEqual(proposed.run);expect(await readDraft(before.runId,draft.id)).toEqual(draft);expect(await readFacts(before.runId)).toHaveLength(0);expect((await readHistory(before.runId)).filter(r=>r.kind==='interaction')).toHaveLength(0)
  spy.mockRestore();const done=await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true);expect(done.run.money).toBe(3200);expect(await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).toEqual(done)
  await expect(confirmInteraction(command(proposed.run),draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STALE_REVISION'})
})
it('篡改工资候选或起始压力均拒绝，不能用较低压力预览高报酬',async()=>{
  const run=await ready(70),start=await beginInteraction(command(run),'work_market',()=>true),proposed=await previewInteraction(command(start.run),start.run.pendingInteractionId!,()=>true),draft=(await readDraft(run.runId,start.run.pendingInteractionId!))!,db=await gameDB()
  if(draft.preview!.change.target!=='money')throw new Error('工作缺少工资')
  await db.put('drafts',{...draft,preview:{...draft.preview!,change:{...draft.preview!.change,delta:200,after:run.money+200}}})
  await expect(confirmInteraction(command(proposed.run),draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  await db.put('drafts',{...draft,startContext:{...draft.startContext,stress:0}})
  await expect(confirmInteraction(command(proposed.run),draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  expect(await readLatestRun()).toEqual(proposed.run);expect(await readFacts(run.runId)).toHaveLength(0)
})

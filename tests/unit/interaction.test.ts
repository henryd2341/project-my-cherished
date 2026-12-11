import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily, updateProfile } from '../../src/application/game'
import { choosePolicy, skipSchool, endMonth } from '../../src/application/month'
import { beginInteraction, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { purchasePreset, equipGarment } from '../../src/application/wardrobe'
import { closeGameDB, gameDB, readLatestRun, readHistory, readDraft, readFacts } from '../../src/persistence/repository'
import type { RunState } from '../../src/domain/state'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../../src/application/store'
import { relationshipGrade } from '../../src/content/rules'
import * as repository from '../../src/persistence/repository'

const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
const ready=async()=>{let run=await createFamily(command(),profile,()=>true);run=await choosePolicy(command(run),'considerate',()=>true);return skipSchool(command(run),()=>true)}
const begin=(run:RunState,id='talk_parent')=>beginInteraction(command(run),id,()=>true)
const preview=(run:RunState)=>previewInteraction(command(run),run.pendingInteractionId!,()=>true)
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it.each(['talk_parent','talk_jocelyn','talk_hudson','talk_berenice'])('%s 先预占与预览、确认才写原文事实和单项+1；初识不重奖',async id=>{
  const original=await ready(),started=await begin(original,id),run=started.run
  expect(run.actionPoints).toBe(6);expect(run.daughter).toEqual(original.daughter);expect(await readFacts(run.runId)).toHaveLength(0)
  let draft=(await readDraft(run.runId,run.pendingInteractionId!))!
  expect(draft.reservation).toEqual({actionPoints:1,money:0});expect(draft.messages.length).toBeGreaterThanOrEqual(8)
  expect(draft.playerRole).toBe(id==='talk_parent'?'parent':'daughter');expect(draft.locationId).toBe(id==='talk_parent'?'home':'academy')
  const proposed=await preview(run);draft=(await readDraft(run.runId,run.pendingInteractionId!))!
  expect(proposed.run.daughter).toEqual(original.daughter);expect(proposed.run.relationships).toEqual(original.relationships)
  expect(draft.preview!.change).toMatchObject({delta:1});expect(draft.preview!.runRevision).toBe(proposed.run.revision)
  expect(await readHistory(run.runId)).toHaveLength(4);expect(await readFacts(run.runId)).toHaveLength(0)
  const intent=command(proposed.run),completed=await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)
  expect(completed.run.actionPoints).toBe(5);expect(completed.run.pendingInteractionId).toBeNull()
  expect(await readDraft(run.runId,draft.id)).toBeUndefined()
  const history=await readHistory(run.runId),record=history.at(-1)!
  expect(record.kind).toBe('interaction');expect(history.filter(r=>r.kind==='origin')).toHaveLength(3)
  expect(completed.result).toEqual({kind:'record',recordId:record.recordId})
  if(record.kind!=='interaction')throw new Error('missing interaction')
  expect(record.messages).toEqual(draft.messages);expect(record.settlement).toEqual(draft.preview)
  const facts=await readFacts(run.runId)
  expect(facts).toHaveLength(1);expect(facts[0]!.sourceRecordId).toBe(record.recordId)
  expect(facts[0]!.sourceMessageIds).toEqual(draft.messages.map(m=>m.id));expect(facts[0]!.knownBy).toEqual(draft.participantIds)
  const target=draft.preview!.change.target
  if(target==='money'||target==='exploration'||target==='event'||target==='ai')throw new Error('固定普通交流只能改变关系')
  if(target==='parent')expect(completed.run.daughter.parentBond).toBe(original.daughter.parentBond+1)
  else {expect(completed.run.relationships[target].affection).toBe(1);expect(completed.run.daughter).toEqual(original.daughter);expect(completed.run.relationships[target].notes).toBe(record.summary)}
  expect(await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).toEqual(completed)
})
it('预占期间全部其他养成写锁，API设置不在游戏库；放弃只释放本段并保留已购成衣',async()=>{
  let run=await ready();run=await purchasePreset(command(run),'berry-dress',()=>true);const original=run
  run=(await begin(run)).run
  await expect(begin(run,'talk_hudson')).rejects.toMatchObject({code:'INTERACTION_PENDING'})
  await expect(endMonth(command(run),()=>true)).rejects.toMatchObject({code:'INTERACTION_PENDING'})
  await expect(purchasePreset(command(run),'sage-dress',()=>true)).rejects.toMatchObject({code:'INTERACTION_PENDING'})
  await expect(equipGarment(command(run),'berry-dress',()=>true)).rejects.toMatchObject({code:'INTERACTION_PENDING'})
  await expect(updateProfile(command(run),{parentName:'改名',daughterName:'小芙',appearance:''})).rejects.toMatchObject({code:'INTERACTION_PENDING'})
  run=(await preview(run)).run;const id=run.pendingInteractionId!,intent=command(run)
  const abandoned=await abandonInteraction(intent,id,()=>true)
  expect(abandoned.run.daughter).toEqual(original.daughter);expect(abandoned.run.money).toBe(2700);expect(abandoned.run.actionPoints).toBe(6)
  expect(abandoned.run.ownedGarments).toContain('berry-dress');expect(await readDraft(run.runId,id)).toBeUndefined();expect(await readFacts(run.runId)).toHaveLength(0)
  expect(await abandonInteraction(intent,id,()=>true)).toEqual(abandoned)
})
it('恢复草稿和预览不重新预占；旧回执保留原身份，不冒充后来结果',async()=>{
  const initial=await ready(),intent=command(initial),started=await beginInteraction(intent,'talk_jocelyn',()=>true)
  await closeGameDB();expect(await readLatestRun()).toEqual(started.run)
  const proposed=await preview(started.run),draft=(await readDraft(started.run.runId,started.run.pendingInteractionId!))!
  await closeGameDB();expect((await readDraft(draft.runId,draft.id))!.preview).toEqual(draft.preview)
  const confirm=command(proposed.run),done=await confirmInteraction(confirm,draft.id,draft.preview!.id,()=>true)
  const next=await begin(done.run,'talk_hudson')
  const repeated=await beginInteraction(intent,'talk_jocelyn',()=>true)
  expect(repeated.run).toEqual(next.run);expect(repeated.result).toEqual(started.result)
  expect((await confirmInteraction(confirm,draft.id,draft.preview!.id,()=>true)).result).toEqual(done.result)
  expect((await readHistory(draft.runId)).filter(r=>r.kind==='interaction')).toHaveLength(1)
})
it('输入、阶段、零AP、横竖屏及预览身份门禁拒绝，旧候选不能落库',async()=>{
  const setup=await createFamily(command(),profile,()=>true)
  await expect(begin(setup)).rejects.toMatchObject({code:'INVALID_PHASE'})
  let run=await choosePolicy(command(setup),'independent',()=>true);run=await skipSchool(command(run),()=>true)
  await expect(begin(run,'fake')).rejects.toThrow()
  await expect(beginInteraction(command(run),'talk_parent',()=>false)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  let checks=0;await expect(beginInteraction(command(run),'talk_parent',()=>++checks===1)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  run={...run,actionPoints:0};await (await gameDB()).put('runs',run)
  await expect(begin(run)).rejects.toMatchObject({code:'INSUFFICIENT_ACTION_POINTS'})
  run={...run,actionPoints:6};await (await gameDB()).put('runs',run);run=(await begin(run)).run
  await expect(confirmInteraction(command(run),run.pendingInteractionId!,crypto.randomUUID(),()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  run=(await preview(run)).run
  await expect(confirmInteraction(command(run),run.pendingInteractionId!,crypto.randomUUID(),()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  await expect(previewInteraction(command(run),crypto.randomUUID(),()=>true)).rejects.toMatchObject({code:'INTERACTION_MISSING'})
})
it('完整结算任一存储写失败时历史/事实/费用/草稿/回执一起回滚，同意图重试一次',async()=>{
  let run=(await begin(await ready(),'talk_hudson')).run;run=(await preview(run)).run
  const draft=(await readDraft(run.runId,run.pendingInteractionId!))!,intent=command(run),history=await readHistory(run.runId)
  const original=IDBObjectStore.prototype.add
  for(const store of ['history','facts','commands']){
    const fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name===store)throw new DOMException('quota','QuotaExceededError');return original.apply(this,args)})
    await expect(confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'})
    fail.mockRestore();expect(await readLatestRun()).toEqual(run);expect(await readHistory(run.runId)).toEqual(history);expect(await readFacts(run.runId)).toHaveLength(0);expect(await readDraft(run.runId,draft.id)).toEqual(draft)
  }
  const done=await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)
  expect(done.run.actionPoints).toBe(5);expect(await readFacts(run.runId)).toHaveLength(1)
})
it('陈旧双页提交不能确认或放弃别的互动；关系上限实际+0，历史姓名不随后改名',async()=>{
  let run=await ready();run={...run,daughter:{...run.daughter,parentBond:1000}};await (await gameDB()).put('runs',run)
  run=(await begin(run)).run;run=(await preview(run)).run
  const draft=(await readDraft(run.runId,run.pendingInteractionId!))!,stale=command(run)
  expect(draft.preview!.change).toMatchObject({before:1000,delta:0,after:1000})
  const done=await confirmInteraction(command(run),draft.id,draft.preview!.id,()=>true)
  await expect(abandonInteraction(stale,draft.id,()=>true)).rejects.toMatchObject({code:'STALE_REVISION'})
  const history=await readHistory(run.runId)
  await updateProfile(command(done.run),{parentName:'新家长',daughterName:'新名',appearance:''})
  expect(await readHistory(run.runId)).toEqual(history);expect(history.at(-1)!.text).toContain('梅芙')
})
it.each([19,39,60,999,1000])('NPC关系端点%s按实际增量进入正确档位，不隐藏经历补充',async before=>{
  let run=await ready();run={...run,relationships:{...run.relationships,jocelyn:{...run.relationships.jocelyn,affection:before}}};await (await gameDB()).put('runs',run)
  run=(await preview((await begin(run,'talk_jocelyn')).run)).run
  const draft=(await readDraft(run.runId,run.pendingInteractionId!))!,after=Math.min(1000,before+1)
  expect(draft.preview!.change).toEqual({target:'jocelyn',before,delta:after-before,after})
  const done=await confirmInteraction(command(run),draft.id,draft.preview!.id,()=>true)
  expect(relationshipGrade(done.run.relationships.jocelyn.affection)).toBe(before===19?'熟络':before===39?'好友':'挚友')
  expect(done.run.relationships.jocelyn.notes).toContain('只看不碰')
})
it('预占与预览失败也不发布Pinia、草稿或回执，规则拒绝被篡改的免费交流',async()=>{
  setActivePinia(createPinia());const store=useGameStore(),run=await ready();await store.refresh()
  const intent=command(run),add=IDBObjectStore.prototype.add
  let fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='commands')throw new DOMException('quota','QuotaExceededError');return add.apply(this,args)})
  await expect(store.applyCommand(()=>beginInteraction(intent,'talk_parent',()=>true))).rejects.toMatchObject({code:'STORAGE_FULL'})
  expect(store.run).toEqual(run);expect(store.draft).toBeUndefined();expect(await (await gameDB()).count('drafts')).toBe(0)
  fail.mockRestore();await store.applyCommand(()=>beginInteraction(intent,'talk_parent',()=>true))
  const before=await readLatestRun(),draft=(await readDraft(run.runId,before!.pendingInteractionId!))!
  fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='commands')throw new DOMException('quota','QuotaExceededError');return add.apply(this,args)})
  await expect(store.applyCommand(()=>preview(before!))).rejects.toThrow();expect(store.draft?.stage).toBe('dialogue');expect(await readDraft(run.runId,draft.id)).toEqual(draft)
  fail.mockRestore();await (await gameDB()).put('drafts',{...draft,reservation:{actionPoints:0,money:0}})
  await expect(preview(before!)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
})
it('命令完成与发布之间另一页推进预览，Pinia仍发布同一事务版本的状态和草稿',async()=>{
  setActivePinia(createPinia());const store=useGameStore(),run=await ready()
  const result=await store.applyCommand(async()=>{
    const begun=await begin(run)
    await preview(begun.run)
    return begun
  })
  expect(result?.kind).toBe('interaction')
  expect(store.run?.revision).toBe(store.draft?.preview?.runRevision)
  const current=await readLatestRun(),draft=(await readDraft(run.runId,current!.pendingInteractionId!))!
  await store.applyCommand(()=>confirmInteraction(command(current!),draft.id,draft.preview!.id,()=>true))
  expect(store.run?.actionPoints).toBe(5);expect(store.draft).toBeUndefined()
})
it('迟到的旧读取不能覆盖已经发布的新状态和草稿',async()=>{
  setActivePinia(createPinia());const store=useGameStore(),run=await ready()
  const begun=await begin(run),old=await repository.readGameProjection(run.runId)
  await preview(begun.run);const latest=await repository.readGameProjection(run.runId)
  let release!:(value:typeof old)=>void
  vi.spyOn(repository,'readGameProjection').mockImplementationOnce(()=>new Promise(resolve=>{release=resolve})).mockResolvedValueOnce(latest)
  const first=store.refresh();await store.refresh();release(old);await first
  expect(store.run).toEqual(latest.run);expect(store.draft).toEqual(latest.draft)
})

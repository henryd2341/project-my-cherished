import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool, endMonth } from '../../src/application/month'
import { beginInteraction, chooseExploration, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { closeGameDB, gameDB, readLatestRun, readDraft, readHistory, readFacts } from '../../src/persistence/repository'
import type { RunState } from '../../src/domain/state'

const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
async function ready(cursor=0){let run=await createFamily(command(),profile,()=>true);run=await choosePolicy(command(run),'considerate',()=>true);run=await skipSchool(command(run),()=>true);run={...run,explorationCursor:cursor,daughter:{...run.daughter,stress:50,mood:40}};await (await gameDB()).put('runs',run);return run}
async function choose(run:RunState,choice:string){const start=await beginInteraction(command(run),'explore_river',()=>true);return chooseExploration(command(start.run),start.run.pendingInteractionId!,choice,()=>true)}
async function finish(run:RunState){const p=await previewInteraction(command(run),run.pendingInteractionId!,()=>true),d=(await readDraft(run.runId,run.pendingInteractionId!))!;return confirmInteraction(command(p.run),d.id,d.preview!.id,()=>true)}
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it.each([[0,'observe_plants',{perception:1}],[0,'enjoy_view',{mood:5}],[1,'collect_pages',{goodness:1,stress:2}],[1,'walk_around',{}],[2,'rescue_fish',{goodness:1,stress:2}],[2,'observe_fish',{perception:1}],[0,'leave',{}],[1,'leave',{}],[2,'leave',{}]] as const)('遭遇%s分支%s只取指定收益，确认推进且完整回看',async(cursor,choice,deltas)=>{
  const before=await ready(cursor),chosen=await choose(before,choice),draft=(await readDraft(before.runId,chosen.run.pendingInteractionId!))!
  expect(chosen.run.actionPoints).toBe(6);expect(chosen.run.explorationCursor).toBe(cursor);expect(chosen.run.daughter).toEqual(before.daughter);expect(draft.reservation).toEqual({actionPoints:2,money:0});expect(draft.exploration).toEqual({cursor,choice})
  const done=(await finish(chosen.run)).run
  expect(done.actionPoints).toBe(4);expect(done.explorationCursor).toBe((cursor+1)%3);expect(done.money).toBe(before.money);expect(done.inventory).toEqual(before.inventory);expect(done.relationships).toEqual(before.relationships)
  const d=deltas as {perception?:number;mood?:number;goodness?:number;stress?:number}
  expect(done.daughter).toEqual({...before.daughter,abilities:{...before.daughter.abilities,perception:before.daughter.abilities.perception+(d.perception??0)},mood:40+(d.mood??0),goodness:20+(d.goodness??0),stress:50+(d.stress??0)})
  const record=(await readHistory(done.runId)).at(-1)!;if(record.kind!=='interaction')throw new Error('missing record');expect(record.messages).toEqual(draft.messages);expect(record.activityId).toBe('explore_river');expect(record.locationId).toBe('riverbank');expect((await readFacts(done.runId))[0]!.knownBy).toEqual(['daughter'])
})
it('选择不能累加或跨遭遇，未选不预览，直接结束是明确零收益分支',async()=>{
  const run=await ready(),start=await beginInteraction(command(run),'explore_river',()=>true),id=start.run.pendingInteractionId!
  await expect(previewInteraction(command(start.run),id,()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  await expect(chooseExploration(command(start.run),id,'rescue_fish',()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  const intent=command(start.run),chosen=await chooseExploration(intent,id,'observe_plants',()=>true)
  expect(await chooseExploration(intent,id,'observe_plants',()=>true)).toEqual(chosen)
  await expect(chooseExploration(command(chosen.run),id,'enjoy_view',()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  expect((await readDraft(run.runId,id))!.exploration!.choice).toBe('observe_plants')
})
it('刷新保留分支，放弃不推进；一周轮换后回植物并跨月保持',async()=>{
  let run=await ready(),chosen=await choose(run,'enjoy_view'),id=chosen.run.pendingInteractionId!
  await closeGameDB();expect((await readDraft(run.runId,id))!.exploration).toEqual({cursor:0,choice:'enjoy_view'})
  run=(await abandonInteraction(command(chosen.run),id,()=>true)).run;expect(run.actionPoints).toBe(6);expect(run.explorationCursor).toBe(0);expect(run.daughter.mood).toBe(40)
  for(const choice of ['observe_plants','collect_pages','rescue_fish'])run=(await finish((await choose(run,choice)).run)).run
  expect(run.explorationCursor).toBe(0);expect(run.actionPoints).toBe(0);expect(await readFacts(run.runId)).toHaveLength(3)
  await expect(beginInteraction(command(run),'explore_river',()=>true)).rejects.toMatchObject({code:'INSUFFICIENT_ACTION_POINTS'})
  run=await endMonth(command(run),()=>true);expect(run.explorationCursor).toBe(0)
})
it('压力善恶感知心情按各自上限夹紧，下限合法，无额外奖励',async()=>{
  let run=await ready(2);run={...run,daughter:{...run.daughter,stress:100,goodness:100}};await (await gameDB()).put('runs',run)
  run=(await finish((await choose(run,'rescue_fish')).run)).run;expect(run.daughter.stress).toBe(100);expect(run.daughter.goodness).toBe(100)
  run={...run,daughter:{...run.daughter,mood:98,abilities:{...run.daughter.abilities,perception:1000}}};await (await gameDB()).put('runs',run)
  run=(await finish((await choose(run,'enjoy_view')).run)).run;expect(run.daughter.mood).toBe(100)
  run={...run,explorationCursor:0,daughter:{...run.daughter,goodness:-100,stress:0}};await (await gameDB()).put('runs',run)
  run=(await finish((await choose(run,'observe_plants')).run)).run;expect(run.daughter.abilities.perception).toBe(1000);expect(run.daughter.goodness).toBe(-100);expect(run.daughter.stress).toBe(0)
})
it('AP1及竖屏拒绝进入，事务失败不推进或丢分支，原命令重试只结算一次',async()=>{
  let run=await ready();await expect(beginInteraction(command(run),'explore_river',()=>false)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  await (await gameDB()).put('runs',{...run,actionPoints:1});await expect(beginInteraction(command(run),'explore_river',()=>true)).rejects.toMatchObject({code:'INSUFFICIENT_ACTION_POINTS'});await (await gameDB()).put('runs',run)
  run=(await choose(run,'observe_plants')).run;run=(await previewInteraction(command(run),run.pendingInteractionId!,()=>true)).run
  const draft=(await readDraft(run.runId,run.pendingInteractionId!))!,intent=command(run),add=IDBObjectStore.prototype.add
  const spy=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='facts')throw new DOMException('quota','QuotaExceededError');return add.apply(this,args)})
  await expect(confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'});expect(await readLatestRun()).toEqual(run);expect(await readDraft(run.runId,draft.id)).toEqual(draft);expect(await readFacts(run.runId)).toHaveLength(0)
  spy.mockRestore();const done=await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true);expect(done.run.explorationCursor).toBe(1);expect(done.run.actionPoints).toBe(4);expect(await confirmInteraction(intent,draft.id,draft.preview!.id,()=>true)).toEqual(done)
  await expect(confirmInteraction(command(run),draft.id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STALE_REVISION'})
})

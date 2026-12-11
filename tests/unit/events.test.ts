import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool, endMonth } from '../../src/application/month'
import { beginInteraction, chooseEvent, previewInteraction, confirmInteraction, abandonInteraction } from '../../src/application/interaction'
import { closeGameDB, gameDB, readLatestRun, readDraft, readHistory, readFacts } from '../../src/persistence/repository'
import { eventLocation, eventGate, windmillReview } from '../../src/content/events'
import { runSchema, type RunState } from '../../src/domain/state'
import { eventOutcomeSchema } from '../../src/domain/events'
const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
async function ready(policy='independent'){let r=await createFamily(command(),profile,()=>true);r=await choosePolicy(command(r),policy,()=>true);return skipSchool(command(r),()=>true)}
async function next(r:RunState){r=await endMonth(command(r),()=>true);if(r.phase==='review')return r;r=await choosePolicy(command(r),r.policy,()=>true);return skipSchool(command(r),()=>true)}
async function select(r:RunState,id:string,choice:string){let out=await beginInteraction(command(r),id,()=>true);return chooseEvent(command(out.run),out.run.pendingInteractionId!,choice,()=>true)}
async function finish(r:RunState){const p=await previewInteraction(command(r),r.pendingInteractionId!,()=>true),d=(await readDraft(r.runId,r.pendingInteractionId!))!;return confirmInteraction(command(p.run),d.id,d.preview!.id,()=>true)}
async function node(r:RunState,id:string,choice:string){return (await finish((await select(r,id,choice)).run)).run}
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it.each([['a1_observe',5,'observe',false],['a1_listen',5,'listen',false],['a1_dismantle',0,'dismantle',true],['exit',0,null,false]] as const)('A1 %s 保留参与方式与负面事实，不附送其他奖励',async(choice,affection,participation,damaged)=>{
  const before=await ready(),chosen=await select(before,'event_a1',choice),d=(await readDraft(before.runId,chosen.run.pendingInteractionId!))!
  expect(chosen.run.chains.windmill.submitted).toHaveLength(0);expect(chosen.run.actionPoints).toBe(6)
  const run=(await finish(chosen.run)).run;expect(run.relationships.jocelyn.affection).toBe(affection);expect(run.actionPoints).toBe(5);expect(run.money).toBe(before.money);expect(run.inventory).toEqual(before.inventory);expect(run.daughter).toEqual(before.daughter)
  expect(run.chains.windmill.submitted[0]!.outcome).toMatchObject({participation,damaged});expect(run.chains.windmill.status).toBe(choice==='exit'?'exited':'active');expect((await readFacts(run.runId))[0]!.knownBy).toEqual(['daughter','jocelyn'])
  const record=(await readHistory(run.runId)).at(-1)!;if(record.kind!=='interaction')throw new Error('missing');expect(record.messages).toEqual(d.messages);expect(record.messages.length).toBeGreaterThanOrEqual(8)
  if(damaged){expect(record.summary).toContain('擅自拆动');expect(windmillReview(run)).toContain('损伤')}
})
it.each([['independent',0],['considerate',3],['curious',0]])('%s 最早与延期跨月路径，倾听可继续，私下约定不转公开',async(policy,delay)=>{
  let run=await ready(policy);for(let i=0;i<delay;i++)run=await next(run)
  const start=run.monthIndex;run=await node(run,'event_a1','a1_listen')
  await expect(beginInteraction(command(run),'event_a2',()=>true)).rejects.toMatchObject({code:'ACTIVITY_LOCKED'})
  expect(eventGate(run,'event_a2')).toContain('下个月');run=await next(run);run=await node(run,'event_a2','a2_private')
  expect(run.chains.windmill.submitted[1]!.outcome).toMatchObject({location:'academy',sharing:'private',consent:true})
  run=await next(run);expect(eventLocation(run,'event_a3')).toBe('academy');const chosen=await select(run,'event_a3','a3_intermittent'),draft=(await readDraft(run.runId,chosen.run.pendingInteractionId!))!;expect(draft.locationId).toBe('academy');expect(draft.messages.map(m=>m.text).join('')).toContain('只有我们两个人')
  run=(await finish(chosen.run)).run;expect(run.chains.windmill.status).toBe('completed');expect(run.chains.windmill.submitted.map(s=>s.monthIndex)).toEqual([start,start+1,start+2]);expect(run.chains.windmill.submitted[2]!.outcome).toMatchObject({toy:'intermittent',keptPromise:true});expect(run.relationships.jocelyn.affection).toBe(policy==='considerate'?24:20)
  while(run.phase!=='review')run=await next(run);expect(run.chains.windmill.submitted).toHaveLength(3);expect(windmillReview(run)).toContain('阶段结束')
})
it('擅拆后续不重置，广场约定和修复稳定分开保存；负向不被体贴放大',async()=>{
  let run=await ready('considerate');run={...run,relationships:{...run.relationships,jocelyn:{...run.relationships.jocelyn,affection:10}}};await (await gameDB()).put('runs',run)
  run=await node(run,'event_a1','a1_dismantle');expect(run.relationships.jocelyn.affection).toBe(5);run=await next(run)
  const begin=await beginInteraction(command(run),'event_a2',()=>true);expect((await readDraft(run.runId,begin.run.pendingInteractionId!))!.messages.map(m=>m.text).join('')).toContain('上次你没有问我')
  run=(await finish((await chooseEvent(command(begin.run),begin.run.pendingInteractionId!,'a2_square',()=>true)).run)).run;expect(run.relationships.jocelyn.affection).toBe(11);run=await next(run);expect(eventLocation(run,'event_a3')).toBe('windmill_square')
  const a3=await select(run,'event_a3','a3_stable'),a3draft=(await readDraft(run.runId,a3.run.pendingInteractionId!))!;const recall=a3draft.messages.find(m=>m.text.includes('早先被你拆松'))!;expect(recall).toBeTruthy();run=(await finish(a3.run)).run;expect((await readFacts(run.runId)).find(f=>f.sourceRecordId===run.chains.windmill.submitted[2]!.recordId)!.sourceMessageIds).toContain(recall.id);expect(run.relationships.jocelyn.affection).toBe(23);expect(run.chains.windmill.submitted[2]!.outcome).toMatchObject({toy:'stable',keptPromise:true});expect(windmillReview(run)).toContain('擅自拆动')
})
it.each(['a2_breach','exit'])('A2 %s 确认退出只扣本节点1AP，普通交流仍可用',async(choice)=>{
  let run=await node(await ready(),'event_a1','a1_observe');run=await next(run);run=await node(run,'event_a2',choice)
  expect(windmillReview(run)).toContain(choice==='exit'?'礼貌退出':'坚持越过分享边界');expect(run.chains.windmill.status).toBe('exited');expect(run.actionPoints).toBe(5);expect(run.relationships.jocelyn.affection).toBe(choice==='exit'?5:0)
  await expect(beginInteraction(command(run),'event_a3',()=>true)).rejects.toMatchObject({code:'ACTIVITY_LOCKED'});expect((await beginInteraction(command(run),'talk_jocelyn',()=>true)).run.pendingInteractionId).toBeTruthy()
})
it.each(['a3_break_promise','exit'])('A3 %s 留存受挫或礼貌退出，不假装玩具修好',async(choice)=>{
  let run=await node(await ready(),'event_a1','a1_listen');run=await next(run);run=await node(run,'event_a2','a2_private');run=await next(run);run=await node(run,'event_a3',choice)
  expect(run.relationships.jocelyn.affection).toBe(choice==='exit'?10:5);expect(run.chains.windmill.status).toBe(choice==='exit'?'exited':'completed');expect(run.chains.windmill.submitted[2]!.outcome).toMatchObject({toy:'unadjusted',keptPromise:choice==='exit'?null:false})
  expect(windmillReview(run)).toContain(choice==='exit'?'退出':'违背')
})
it('暂缓无命令、放弃不发生；未完成半年保持实际进度，无强制结局',async()=>{
  let run=await ready();expect(eventGate(run,'event_a1')).toBe('');expect(await readLatestRun()).toEqual(run)
  const chosen=await select(run,'event_a1','a1_dismantle');run=(await abandonInteraction(command(chosen.run),chosen.run.pendingInteractionId!,()=>true)).run;expect(run.chains.windmill.submitted).toHaveLength(0);expect(run.actionPoints).toBe(6)
  run=await node(run,'event_a1','a1_listen');while(run.phase!=='review')run=await next(run);expect(run.chains.windmill.status).toBe('active');expect(run.chains.windmill.submitted).toHaveLength(1);expect(windmillReview(run)).toContain('尚未完成')
})
it('跨节点选项拒绝，确认失败回滚，预览刷新和原命令重试不重复节点',async()=>{
  const start=await beginInteraction(command(await ready()),'event_a1',()=>true),id=start.run.pendingInteractionId!
  await expect(chooseEvent(command(start.run),id,'a3_stable',()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  const chosen=await chooseEvent(command(start.run),id,'a1_observe',()=>true);await expect(chooseEvent(command(chosen.run),id,'a1_listen',()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'})
  const p=await previewInteraction(command(chosen.run),id,()=>true),draft=(await readDraft(p.run.runId,id))!,intent=command(p.run)
  await closeGameDB();expect(await readDraft(p.run.runId,id)).toEqual(draft)
  const add=IDBObjectStore.prototype.add,spy=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='facts')throw new DOMException('quota','QuotaExceededError');return add.apply(this,args)})
  await expect(confirmInteraction(intent,id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'});expect(await readLatestRun()).toEqual(p.run);expect(await readFacts(p.run.runId)).toHaveLength(0);spy.mockRestore()
  const done=await confirmInteraction(intent,id,draft.preview!.id,()=>true);expect(done.run.chains.windmill.submitted).toHaveLength(1);expect(await confirmInteraction(intent,id,draft.preview!.id,()=>true)).toEqual(done)
  await expect(confirmInteraction(command(p.run),id,draft.preview!.id,()=>true)).rejects.toMatchObject({code:'STALE_REVISION'})
})
it('好感上限实际增量夹紧；节点顺序、未来月份、矛盾同意与篡改候选拒绝',async()=>{
  let run=await ready('considerate');run={...run,relationships:{...run.relationships,jocelyn:{...run.relationships.jocelyn,affection:999}}};await (await gameDB()).put('runs',run)
  const chosen=await select(run,'event_a1','a1_observe'),p=await previewInteraction(command(chosen.run),chosen.run.pendingInteractionId!,()=>true),d=(await readDraft(run.runId,chosen.run.pendingInteractionId!))!
  if(d.preview!.change.target!=='event')throw new Error('missing event')
  expect(d.preview!.change.relationships[0]).toMatchObject({baseDelta:5,delta:1,after:1000})
  await (await gameDB()).put('drafts',{...d,preview:{...d.preview!,change:{...d.preview!.change,relationships:[{...d.preview!.change.relationships[0]!,baseDelta:10}]}}})
  await expect(confirmInteraction(command(p.run),d.id,d.preview!.id,()=>true)).rejects.toMatchObject({code:'PREVIEW_INVALID'});await (await gameDB()).put('drafts',d)
  const done=(await confirmInteraction(command(p.run),d.id,d.preview!.id,()=>true)).run
  expect(runSchema.safeParse({...done,chains:{windmill:{...done.chains.windmill,submitted:[{...done.chains.windmill.submitted[0]!,monthIndex:5}]}}}).success).toBe(false)
  expect(eventOutcomeSchema.safeParse({nodeId:'event_a2',mode:'continue',location:'academy',sharing:'quiet_public',consent:true,boundaryResponse:'agreed'}).success).toBe(false)
  expect(eventOutcomeSchema.safeParse({nodeId:'event_a3',mode:'complete',toy:'stable',keptPromise:false,consequence:'trust'}).success).toBe(false)
  expect(runSchema.safeParse({...done,chains:{windmill:{status:'completed',submitted:done.chains.windmill.submitted}}}).success).toBe(false)
})

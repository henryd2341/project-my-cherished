import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import fc from 'fast-check'
import { createFamily, updateProfile } from '../../src/application/game'
import { choosePolicy, confirmSchedule, resolveCourse, skipSchool, endMonth } from '../../src/application/month'
import { purchasePreset, equipGarment } from '../../src/application/wardrobe'
import { closeGameDB, gameDB, readHistory, readLatestRun } from '../../src/persistence/repository'
import { runSchema, type RunState } from '../../src/domain/state'
import { courses, type SlotId } from '../../src/content/courses'

const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
const create=()=>createFamily(command(),profile,()=>true)
const policy=(run:RunState,id='independent')=>choosePolicy(command(run),id,()=>true)
const schedule=(run:RunState,slots:SlotId[]=['sword','sword','sword'])=>confirmSchedule(command(run),slots,()=>true)
const next=(run:RunState)=>resolveCourse(command(run),run.monthPlan!.nextSlotIndex,()=>true)
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it('方针明确确认且月内锁定；三课一次扣费，游标及回执重开仍有效',async()=>{
  let run=await create()
  await expect(schedule(run)).rejects.toMatchObject({code:'POLICY_REQUIRED'})
  await expect(skipSchool(command(run),()=>true)).rejects.toMatchObject({code:'POLICY_REQUIRED'})
  run=await policy(run)
  await expect(policy(run,'curious')).rejects.toMatchObject({code:'INVALID_PHASE'})
  const planIntent=command(run)
  run=await confirmSchedule(planIntent,['sword','sword','sword'],()=>true)
  expect(run.money).toBe(2700);expect(run.actionPoints).toBe(6)
  const slotIntent=command(run)
  run=await resolveCourse(slotIntent,0,()=>true)
  await closeGameDB();expect(await readLatestRun()).toEqual(run)
  expect(await resolveCourse(slotIntent,0,()=>true)).toEqual(run)
  expect(await confirmSchedule(planIntent,['sword','sword','sword'],()=>true)).toEqual(run)
  await expect(resolveCourse(command(run),0,()=>true)).rejects.toMatchObject({code:'INVALID_PHASE'})
  run=await next(run);run=await next(run)
  expect(run.phase).toBe('free_action');expect(run.money).toBe(2700)
  expect((await readHistory(run.runId)).filter(row=>row.kind==='course')).toHaveLength(3)
})
it('T02：压力68两次剑术逐位取起始压力、先方针再系数并四舍五入',async()=>{
  let run=await policy(await create());run={...run,daughter:{...run.daughter,stress:68}}
  await (await gameDB()).put('runs',run);run=await schedule(run);run=await next(run)
  expect([run.daughter.abilities.physique,run.daughter.abilities.perception,run.daughter.specialties.sword,run.daughter.stress]).toEqual([23,21,10,73])
  run=await next(run)
  expect([run.daughter.abilities.physique,run.daughter.abilities.perception,run.daughter.specialties.sword,run.daughter.stress]).toEqual([25,22,18,78])
})
it.each([[69,3,10],[70,2,8],[89,2,8],[90,2,6]])('压力%s的边界',async(stress,main,specialty)=>{
  let run=await policy(await create());run={...run,daughter:{...run.daughter,stress}}
  await (await gameDB()).put('runs',run);run=await next(await schedule(run))
  expect(run.daughter.abilities.physique).toBe(20+main);expect(run.daughter.specialties.sword).toBe(specialty)
})
it('十六课程映射完整，善良体贴无课程或性格额外奖励',async()=>{
  const expected={sword:['physique','perception'],archery:['perception','physique'],unarmed:['physique','perception'],willpower:['physique','perception'],mathematics:['intellect','perception'],magic:['perception','intellect'],science:['intellect','perception'],law:['intellect','charm'],literature:['intellect','charm'],music:['perception','charm'],painting:['perception','physique'],sculpture:['perception','physique'],faith:['perception','charm'],social:['charm','perception'],housework:['physique','intellect'],beauty:['charm','perception']}
  expect(Object.fromEntries(Object.entries(courses).map(([id,c])=>[id,[c.main,c.secondary]]))).toEqual(expected)
  const original=await create();let run=await policy(original,'considerate');run=await next(await schedule(run,['law','rest','rest']))
  expect(run.daughter.abilities).toEqual({...original.daughter.abilities,intellect:22,charm:21})
  expect(run.daughter.specialties.law).toBe(10);expect(run.daughter.personality).toBe(original.daughter.personality)
  expect(run.daughter.parentBond).toBe(original.daughter.parentBond);expect(run.relationships).toEqual(original.relationships)
})
it('好奇首次每月重置，休息独立恢复且不消耗首次',async()=>{
  let run=await policy(await create(),'curious');run={...run,daughter:{...run.daughter,stress:100,mood:50}}
  await (await gameDB()).put('runs',run);run=await schedule(run,['rest','sword','sword']);run=await next(run)
  expect(run.daughter.stress).toBe(90);expect(run.daughter.mood).toBe(55);expect(run.monthPlan!.studiedSubjects).toEqual([])
  run=await next(run);expect(run.daughter.specialties.sword).toBe(9)
  run=await next(run);expect(run.daughter.specialties.sword).toBe(15)
  run=await endMonth(command(run),()=>true)
  expect(run.policy).toBe('curious');expect(run.policyChosen).toBe(false);expect(run.monthPlan).toBeNull()
  run=await policy(run,'curious');run=await next(await schedule(run))
  expect(run.daughter.specialties.sword).toBe(24)
})
it('逃课只有叛逆+5与压力-15，不能排课后退款逃课；全休息也必须确认',async()=>{
  let run=await policy(await create());const original=run
  run=await skipSchool(command(run),()=>true)
  expect(run.daughter).toEqual({...original.daughter,rebelliousness:5,stress:0})
  expect(run.money).toBe(3000);expect(run.actionPoints).toBe(6);expect(run.monthPlan).toBeNull()
  await expect(skipSchool(command(run),()=>true)).rejects.toMatchObject({code:'INVALID_PHASE'})
  run=await policy(await endMonth(command(run),()=>true));run=await schedule(run,['rest','rest','rest'])
  expect(run.phase).toBe('studying');expect(run.money).toBe(4000)
  await expect(skipSchool(command(run),()=>true)).rejects.toMatchObject({code:'INVALID_PHASE'})
})
it('输入、资金、阶段、竖屏和未结算门禁均在事务内拒绝',async()=>{
  let run=await policy(await create())
  await expect(confirmSchedule(command(run),['sword'],()=>true)).rejects.toThrow()
  await expect(confirmSchedule(command(run),['fake','rest','rest'],()=>true)).rejects.toThrow()
  await expect(endMonth(command(run),()=>true)).rejects.toMatchObject({code:'INVALID_PHASE'})
  await expect(confirmSchedule(command(run),['rest','rest','rest'],()=>false)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  let checks=0
  await expect(confirmSchedule(command(run),['rest','rest','rest'],()=>++checks===1)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  run={...run,money:99};await (await gameDB()).put('runs',run)
  await expect(schedule(run)).rejects.toMatchObject({code:'INSUFFICIENT_FUNDS'})
  run={...run,pendingInteractionId:crypto.randomUUID()};await (await gameDB()).put('runs',run)
  await expect(skipSchool(command(run),()=>true)).rejects.toMatchObject({code:'INTERACTION_PENDING'})
  expect(await readLatestRun()).toEqual(run)
})
it('课程和跨月保存失败全部回滚，重试只落一次；陈旧页面不能多推进',async()=>{
  let run=await schedule(await policy(await create()))
  const original=run,intent=command(run),history=await readHistory(run.runId),add=IDBObjectStore.prototype.add
  const fail=()=>vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='commands')throw new DOMException('测试保存失败','QuotaExceededError');return add.apply(this,args)})
  let spy=fail();await expect(resolveCourse(intent,0,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'})
  expect(await readLatestRun()).toEqual(original);expect(await readHistory(run.runId)).toEqual(history)
  spy.mockRestore();run=await resolveCourse(intent,0,()=>true)
  await expect(resolveCourse(command(original),0,()=>true)).rejects.toMatchObject({code:'STALE_REVISION'})
  run=await next(await next(run));const prior=run,monthIntent=command(run)
  spy=fail();await expect(endMonth(monthIntent,()=>true)).rejects.toThrow();expect(await readLatestRun()).toEqual(prior)
  spy.mockRestore();run=await endMonth(monthIntent,()=>true);expect(run.money).toBe(3700);expect(run.actionPoints).toBe(6)
  expect(await endMonth(monthIntent,()=>true)).toEqual(run)
})
it('性质：六个月合法课程/逃课序列只入六次账，重复命令不变、数值夹紧、回顾拒绝养成写入',async()=>{
  await fc.assert(fc.asyncProperty(fc.array(fc.tuple(fc.boolean(),fc.constantFrom('independent','considerate','curious'),fc.array(fc.constantFrom<SlotId>('rest','sword','magic','law'),{minLength:3,maxLength:3})),{minLength:6,maxLength:6}),async months=>{
    await closeGameDB();await deleteDB('cherished-game');let run=await create(),cost=0
    for(const [skip,id,slots] of months){
      run=await policy(run,id)
      if(skip)run=await skipSchool(command(run),()=>true)
      else {cost+=slots.filter(s=>s!=='rest').length*100;run=await schedule(run,slots);for(let i=0;i<3;i++){const intent=command(run);run=await resolveCourse(intent,i,()=>true);expect(await resolveCourse(intent,i,()=>true)).toEqual(run)}}
      const intent=command(run);run=await endMonth(intent,()=>true);expect(await endMonth(intent,()=>true)).toEqual(run);expect(runSchema.safeParse(run).success).toBe(true)
    }
    expect(run.phase).toBe('review');expect(run.monthIndex).toBe(5);expect(run.money).toBe(8000-cost);expect(run.actionPoints).toBe(0)
    await expect(endMonth(command(run),()=>true)).rejects.toMatchObject({code:'READ_ONLY'})
    await expect(purchasePreset(command(run),'berry-dress',()=>true)).rejects.toMatchObject({code:'READ_ONLY'})
    await expect(equipGarment(command(run),'initial-dress',()=>true)).rejects.toMatchObject({code:'READ_ONLY'})
    expect((await updateProfile(command(run),{parentName:'更名',daughterName:'梅芙',appearance:''})).phase).toBe('review')
  }),{numRuns:12})
})
it('成长与情绪上限展示实际增量；旧月初记录可读取默认新字段',async()=>{
  let run=await policy(await create());run={...run,daughter:{...run.daughter,stress:99,abilities:{...run.daughter.abilities,physique:999},specialties:{...run.daughter.specialties,sword:1000}}}
  await (await gameDB()).put('runs',run);run=await next(await schedule(run))
  expect(run.daughter.stress).toBe(100);expect(run.daughter.abilities.physique).toBe(1000);expect(run.daughter.specialties.sword).toBe(1000)
  expect((await readHistory(run.runId)).at(-1)?.text).toContain('剑术 +0')
  const {policy:_,policyChosen:__,monthPlan:___,skippedSchool:____,...old}=run
  expect(runSchema.parse({...old,phase:'month_setup'}).policy).toBeNull()
})

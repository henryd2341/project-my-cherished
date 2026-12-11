import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import fc from 'fast-check'
import { createFamily } from '../../src/application/game'
import { choosePolicy, skipSchool, endMonth } from '../../src/application/month'
import { beginInteraction } from '../../src/application/interaction'
import { performDaily, dailyUnavailable, type DailyAction } from '../../src/application/daily'
import { closeGameDB, gameDB, readLatestRun, readHistory } from '../../src/persistence/repository'
import { runSchema, type RunState } from '../../src/domain/state'

const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
const create=()=>createFamily(command(),profile,()=>true)
async function ready(policy='independent'){let run=await create();run=await choosePolicy(command(run),policy,()=>true);return skipSchool(command(run),()=>true)}
const act=(run:RunState,input:unknown)=>performDaily(command(run),input,()=>true)
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it('合法日常序列：金币、背包、行动点逐笔平衡，重交不重复扣款或写历史',async()=>{
  await fc.assert(fc.asyncProperty(fc.array(fc.nat(255),{minLength:4,maxLength:18}),async choices=>{
    await closeGameDB();await deleteDB('cherished-game')
    let run=await ready(),money=run.money,ap=run.actionPoints
    const inventory={...run.inventory}, initial=(await readHistory(run.runId)).length
    for(const pick of choices){
      const legal:DailyAction[]=[]
      for(const [id,price] of [['candy',50],['herbal_tea',100]] as const){
        if(money>=price)legal.push({kind:'buy',id})
        if(inventory[id]>0)legal.push({kind:'use',id})
      }
      if(ap)for(const id of ['study','observe','exercise','rest'] as const)legal.push({kind:'activity',id})
      const action=legal[pick%legal.length]!,intent=command(run)
      if(action.kind==='activity')ap--
      else if(action.kind==='use')inventory[action.id]--
      else {inventory[action.id]++;money-=action.id==='candy'?50:100}
      const saved=await performDaily(intent,action,()=>true)
      expect(await performDaily(intent,action,()=>true)).toEqual(saved)
      run=saved.run;expect(run).toMatchObject({actionPoints:ap,money,inventory})
      expect(Math.min(ap,money,...Object.values(inventory))).toBeGreaterThanOrEqual(0)
    }
    expect(await readHistory(run.runId)).toHaveLength(initial+choices.length)
  }),{numRuns:20})
},20_000)

it('自由休息与课程休息不同，实际变化夹紧并原子保存反馈',async()=>{
  let run=await ready();run={...run,daughter:{...run.daughter,stress:12,mood:96}};await (await gameDB()).put('runs',run)
  const done=await act(run,{kind:'activity',id:'rest'})
  expect(done.run.daughter).toEqual({...run.daughter,stress:0,mood:100});expect(done.run.actionPoints).toBe(5);expect(done.run.money).toBe(run.money)
  expect(done.result).toMatchObject({kind:'daily'});expect((await readHistory(run.runId)).at(-1)?.text).toContain('压力 12 → 0（-12）')
  expect((await readHistory(run.runId)).at(-1)?.text).toContain('心情 96 → 100（+4）')
})

it.each(['independent','considerate','curious'])('%s 方针和100压力都不改变三项自由训练',async policy=>{
  let run=await ready(policy);run={...run,daughter:{...run.daughter,stress:100,mood:32}};await (await gameDB()).put('runs',run)
  const before=run
  for(const id of ['study','exercise','observe'])run=(await act(run,{kind:'activity',id})).run
  expect(run.actionPoints).toBe(3);expect(run.money).toBe(before.money)
  expect(run.daughter).toEqual({...before.daughter,abilities:{...before.daughter.abilities,intellect:21,physique:21,perception:21}})
  expect(run.relationships).toEqual(before.relationships);expect(run.monthPlan).toEqual(before.monthPlan)
})

it('训练到1000不溢出，恢复满值仍按活动支付，反馈显示零实际变化',async()=>{
  let run=await ready();run={...run,daughter:{...run.daughter,abilities:{...run.daughter.abilities,intellect:999}}};await (await gameDB()).put('runs',run)
  run=(await act(run,{kind:'activity',id:'study'})).run;run=(await act(run,{kind:'activity',id:'study'})).run
  expect(run.daughter.abilities.intellect).toBe(1000);expect((await readHistory(run.runId)).at(-1)?.text).toContain('智力 1000 → 1000（+0）')
  run=(await act(run,{kind:'activity',id:'rest'})).run;expect(run.actionPoints).toBe(3);expect(run.daughter.stress).toBe(0);expect(run.daughter.mood).toBe(100)
})

it('购买不提前生效；零AP也能购买使用，逐件扣数量，旧命令返回原反馈而非新结果',async()=>{
  let run=await ready();run={...run,actionPoints:0,money:150,daughter:{...run.daughter,mood:94,stress:6}};await (await gameDB()).put('runs',run)
  const intent=command(run),bought=await performDaily(intent,{kind:'buy',id:'candy'},()=>true);run=bought.run
  expect(run.inventory).toEqual({candy:1,herbal_tea:0});expect(run.money).toBe(100);expect(run.daughter.mood).toBe(94)
  run=(await act(run,{kind:'buy',id:'herbal_tea'})).run;expect(run.money).toBe(0)
  run=(await act(run,{kind:'use',id:'candy'})).run;expect(run.daughter.mood).toBe(99)
  run=(await act(run,{kind:'use',id:'herbal_tea'})).run;expect(run.daughter.stress).toBe(0);expect(run.inventory).toEqual({candy:0,herbal_tea:0});expect(run.actionPoints).toBe(0)
  await closeGameDB();expect(await readLatestRun()).toEqual(run)
  expect(await performDaily(intent,{kind:'buy',id:'candy'},()=>true)).toEqual({run,result:bought.result})
  await expect(act(run,{kind:'buy',id:'candy'})).rejects.toMatchObject({code:'INSUFFICIENT_FUNDS'})
  await expect(act(run,{kind:'use',id:'candy'})).rejects.toMatchObject({code:'ITEM_MISSING'})
  await expect(act(run,{kind:'activity',id:'rest'})).rejects.toMatchObject({code:'INSUFFICIENT_ACTION_POINTS'})
  expect(await readLatestRun()).toEqual(run)
})

it('不额外限购；两次独立购买、一次双击重放；满心情使用仍耗一件',async()=>{
  let run=await ready();const intent=command(run)
  const [one,two]=await Promise.all([performDaily(intent,{kind:'buy',id:'candy'},()=>true),performDaily(intent,{kind:'buy',id:'candy'},()=>true)])
  expect(one).toEqual(two);run=(await act(one.run,{kind:'buy',id:'candy'})).run
  expect(run.inventory.candy).toBe(2);expect(run.money).toBe(2900)
  run=(await act(run,{kind:'use',id:'candy'})).run;expect(run.inventory.candy).toBe(1);expect(run.daughter.mood).toBe(100)
  expect((await readHistory(run.runId)).at(-1)?.text).toContain('心情 100 → 100（+0）')
})

it('UI原因与事务共同门禁：未安排、竖屏、旋转、互动锁、回顾均无写入',async()=>{
  let run=await create();const action={kind:'buy',id:'candy'} as const
  expect(dailyUnavailable(run,action,true)?.code).toBe('INVALID_PHASE');await expect(act(run,action)).rejects.toMatchObject({code:'INVALID_PHASE'})
  run=await choosePolicy(command(run),'curious',()=>true);run=await skipSchool(command(run),()=>true)
  await expect(performDaily(command(run),action,()=>false)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  let checks=0;await expect(performDaily(command(run),action,()=>++checks===1)).rejects.toMatchObject({code:'LANDSCAPE_REQUIRED'})
  const before=run;run=(await beginInteraction(command(run),'talk_parent',()=>true)).run
  for(const input of [action,{kind:'use',id:'candy'},{kind:'activity',id:'rest'}] as const){expect(dailyUnavailable(run,input,true)?.code).toBe('INTERACTION_PENDING');await expect(act(run,input)).rejects.toMatchObject({code:'INTERACTION_PENDING'})}
  expect(await readLatestRun()).toEqual(run)
  run={...before,monthIndex:5};await (await gameDB()).put('runs',run);run=await endMonth(command(run),()=>true)
  await expect(act(run,action)).rejects.toMatchObject({code:'READ_ONLY'})
})

it.each(['activity','buy','use'])('%s 的回执写失败回滚资源/物品/反馈，原意图重试只发生一次',async kind=>{
  let run=await ready();run={...run,inventory:{candy:1,herbal_tea:0},daughter:{...run.daughter,mood:50,stress:40}};await (await gameDB()).put('runs',run)
  const input={kind,id:kind==='activity'?'rest':'candy'},intent=command(run),history=await readHistory(run.runId),add=IDBObjectStore.prototype.add
  const spy=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='commands')throw new DOMException('注入失败','QuotaExceededError');return add.apply(this,args)})
  await expect(performDaily(intent,input,()=>true)).rejects.toMatchObject({code:'STORAGE_FULL'});expect(await readLatestRun()).toEqual(run);expect(await readHistory(run.runId)).toEqual(history)
  spy.mockRestore();const saved=await performDaily(intent,input,()=>true);expect(await performDaily(intent,input,()=>true)).toEqual(saved)
  await expect(act(run,input)).rejects.toMatchObject({code:'STALE_REVISION'});expect(await readHistory(run.runId)).toHaveLength(history.length+1)
})

it('拒绝未知商品/活动/用户奖励；旧进度默认空背包，数量必须安全非负整数',async()=>{
  const run=await ready()
  for(const input of [{kind:'buy',id:'windmill'},{kind:'activity',id:'charm'},{kind:'use',id:'candy',delta:999}])await expect(act(run,input)).rejects.toThrow()
  const {inventory,...old}=run;expect(inventory).toEqual({candy:0,herbal_tea:0});expect(runSchema.parse(old).inventory).toEqual(inventory)
  for(const value of [-1,0.1,Infinity,NaN,Number.MAX_SAFE_INTEGER+1,'1'])expect(runSchema.safeParse({...run,inventory:{candy:value,herbal_tea:0}}).success).toBe(false)
  expect(await readLatestRun()).toEqual(run)
})

import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB, openDB } from 'idb'
import { createFamily } from '../../src/application/game'
import { equipGarment, purchasePreset } from '../../src/application/wardrobe'
import { closeGameDB, gameDB, readGarment, readLatestRun } from '../../src/persistence/repository'
import type { RunState } from '../../src/domain/state'

const profile={parentName:'林',daughterName:'梅芙',parentRole:'father',jobId:'porter',familyLife:'',appearance:''}
const command=(run?:RunState)=>({runId:run?.runId??crypto.randomUUID(),commandId:crypto.randomUUID(),expectedRevision:run?.revision??0})
beforeEach(async()=>{vi.restoreAllMocks();await closeGameDB();await deleteDB('cherished-game')})

it('购买不自动穿戴；穿戴不花行动点或属性；重复命令与重开不重复收费',async()=>{
  const first=await createFamily(command(),profile,()=>true), intent=command(first)
  const bought=await purchasePreset(intent,'berry-dress',()=>true)
  expect(bought.money).toBe(2700);expect(bought.equippedGarmentId).toBe('initial-dress')
  expect(await purchasePreset(intent,'berry-dress',()=>true)).toEqual(bought)
  const garment=await readGarment(first.runId,'berry-dress')
  const dressed=await equipGarment(command(bought),'berry-dress',()=>true)
  expect(dressed.money).toBe(2700);expect(dressed.actionPoints).toBe(first.actionPoints);expect(dressed.daughter).toEqual(first.daughter)
  await closeGameDB();expect((await readLatestRun())?.equippedGarmentId).toBe('berry-dress')
  expect(await readGarment(first.runId,'berry-dress')).toEqual(garment)
  await expect(purchasePreset(command(dressed),'berry-dress',()=>true)).rejects.toThrow('已经拥有')
})
it('金币不足、竖屏、等待期间旋转与未结算互动均不写入',async()=>{
  const run=await createFamily(command(),profile,()=>true),db=await gameDB()
  await db.put('runs',{...run,money:299})
  await expect(purchasePreset(command(run),'sage-dress',()=>true)).rejects.toThrow('金币不足')
  await expect(purchasePreset(command(run),'sage-dress',()=>false)).rejects.toThrow('横屏')
  let checks=0
  await expect(purchasePreset(command(run),'sage-dress',()=>++checks===1)).rejects.toThrow('横屏')
  await db.put('runs',{...run,pendingInteractionId:crypto.randomUUID()})
  await expect(purchasePreset(command(run),'sage-dress',()=>true)).rejects.toThrow('未结算互动')
  await expect(equipGarment(command(run),'initial-dress',()=>true)).rejects.toThrow('未结算互动')
  expect(await db.count('garments')).toBe(1)
})
it('购买事务失败时扣款、所有权、成衣和回执全部回滚，原意图可重试',async()=>{
  const run=await createFamily(command(),profile,()=>true),intent=command(run)
  const add=IDBObjectStore.prototype.add
  const fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args){if(this.name==='commands')throw new DOMException('测试','QuotaExceededError');return add.apply(this,args)})
  await expect(purchasePreset(intent,'sage-dress',()=>true)).rejects.toThrow()
  expect(await readLatestRun()).toEqual(run);expect(await (await gameDB()).count('garments')).toBe(1)
  fail.mockRestore()
  expect((await purchasePreset(intent,'sage-dress',()=>true)).money).toBe(2700)
})
it('版本1初始参考升级为完整几何，保留进度、所有权和命令回执',async()=>{
  const run=await createFamily(command(),profile,()=>true)
  await closeGameDB();await deleteDB('cherished-game')
  const old=await openDB('cherished-game',1,{upgrade(db){db.createObjectStore('runs',{keyPath:'runId'});db.createObjectStore('garments',{keyPath:['runId','garmentId']});db.createObjectStore('history',{keyPath:['runId','recordId']}).createIndex('byRun','runId');db.createObjectStore('assets',{keyPath:['runId','assetId']});db.createObjectStore('commands',{keyPath:['runId','commandId']})}})
  const {pendingInteractionId,...legacyRun}=run
  expect(pendingInteractionId).toBeNull()
  const receipt={runId:run.runId,commandId:crypto.randomUUID(),revision:run.revision}
  await old.put('runs',legacyRun);await old.put('commands',receipt);await old.put('garments',{runId:run.runId,garmentId:'initial-dress',name:'初始蓝裙',description:'旧静态参考',reference:'maeve-base-v2'})
  old.close()
  const fail=vi.spyOn(IDBCursor.prototype,'update').mockImplementation(()=>{throw new DOMException('升级失败','QuotaExceededError')})
  await expect(readLatestRun()).rejects.toThrow()
  fail.mockRestore()
  const unchanged=await openDB('cherished-game',1)
  expect((await unchanged.get('garments',[run.runId,'initial-dress'])).reference).toBe('maeve-base-v2')
  expect(await unchanged.get('runs',run.runId)).toEqual(legacyRun)
  unchanged.close()
  expect(await readLatestRun()).toEqual(run)
  expect((await readGarment(run.runId,'initial-dress')).design.parts.skirt.indices.length).toBeGreaterThan(1)
  expect(await (await gameDB()).count('garments')).toBe(1)
  expect(await (await gameDB()).get('commands',[run.runId,receipt.commandId])).toEqual(receipt)
})

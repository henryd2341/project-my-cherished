import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { createPinia, setActivePinia } from 'pinia'
import fc from 'fast-check'
import { createFamily, updateProfile } from '../../src/application/game'
import { useGameStore } from '../../src/application/store'
import { closeGameDB, gameDB, readHistory, readLatestRun } from '../../src/persistence/repository'

const profile = { parentName: '林', daughterName: '梅芙', parentRole: 'father', jobId: 'porter', familyLife: '', appearance: '' }
const intent = () => ({ runId: crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: 0 })
beforeEach(async () => { vi.restoreAllMocks(); await closeGameDB(); await deleteDB('cherished-game'); setActivePinia(createPinia()) })

it('回执写入失败时，状态、原文、衣物与 Pinia 全部回滚；原意图可以重试', async () => {
  const command = intent()
  const original = IDBObjectStore.prototype.add
  const fail = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) {
    if (this.name === 'commands') throw new DOMException('测试配额不足', 'QuotaExceededError')
    return original.apply(this, args)
  })
  const store = useGameStore()
  await expect(store.apply(() => createFamily(command, profile, () => true))).rejects.toMatchObject({ code: 'STORAGE_FULL' })
  expect(store.run).toBeNull()
  expect(await readLatestRun()).toBeNull()
  expect(await readHistory(command.runId)).toHaveLength(0)
  expect(await (await gameDB()).count('garments')).toBe(0)
  fail.mockRestore()
  await store.apply(() => createFamily(command, profile, () => true))
  expect(store.run?.money).toBe(3000)
  await store.apply(() => createFamily(command, profile, () => true))
  expect(store.run?.money).toBe(3000)
})

it('编辑存储失败不发布新资料，旧头像及状态继续有效', async () => {
  const store = useGameStore()
  await store.apply(() => createFamily(intent(), profile, () => true))
  const previous = structuredClone(await readLatestRun())!
  const original = IDBObjectStore.prototype.put
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    if (this.name === 'runs') throw new DOMException('测试写入失败', 'UnknownError')
    return original.apply(this, args)
  })
  await expect(store.apply(() => updateProfile({ runId: previous.runId, commandId: crypto.randomUUID(), expectedRevision: previous.revision }, { parentName: '改名', daughterName: '新名', appearance: '' }))).rejects.toMatchObject({ code: 'STORAGE_WRITE_FAILED' })
  expect(store.run).toEqual(previous)
  expect(await readLatestRun()).toEqual(previous)
})

it('打开数据库和创建事务的原生失败也有稳定错误码，可恢复重试', async () => {
  const opening = vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new DOMException('denied', 'SecurityError') })
  await expect(readLatestRun()).rejects.toMatchObject({ code: 'STORAGE_WRITE_FAILED' })
  opening.mockRestore()
  const run = await createFamily(intent(), profile, () => true)
  const start = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new DOMException('closed', 'InvalidStateError') })
  const command = { runId: run.runId, commandId: crypto.randomUUID(), expectedRevision: run.revision }
  const edit = { parentName: '改名', daughterName: '新名', appearance: '' }
  await expect(updateProfile(command, edit)).rejects.toMatchObject({ code: 'STORAGE_WRITE_FAILED' })
  start.mockRestore()
  expect(await readLatestRun()).toEqual(run)
  expect((await updateProfile(command, edit)).profile.parentName).toBe('改名')
})

it('性质：重复意图及任意合法文本不会改变收入、资源或重写记录', async () => {
  await fc.assert(fc.asyncProperty(fc.string({ minLength: 1, maxLength: 40 }).filter(s => s.trim().length > 0), fc.integer({ min: 1, max: 5 }), async (name, repeats) => {
    await closeGameDB(); await deleteDB('cherished-game')
    const command = intent()
    const first = await createFamily(command, { ...profile, daughterName: name }, () => true)
    for (let index = 0; index < repeats; index++) expect(await createFamily(command, { ...profile, daughterName: name }, () => true)).toEqual(first)
    expect(first.money).toBe(3000)
    expect(await readHistory(command.runId)).toHaveLength(3)
  }), { numRuns: 30 })
})

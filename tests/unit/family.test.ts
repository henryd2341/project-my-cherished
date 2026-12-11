import { beforeEach, describe, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { createFamily, updateProfile } from '../../src/application/game'
import { readHistory, readLatestRun, closeGameDB } from '../../src/persistence/repository'
import { newGameSchema } from '../../src/domain/state'
import { grade, jobs, relationshipGrade } from '../../src/content/rules'

const profile = { parentName: '林', parentRole: 'mother' as const, jobId: 'porter' as const, appearance: '', familyLife: '普通的一家', daughterName: '梅芙' }
const intent = () => ({ runId: crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: 0 })

beforeEach(async () => { await closeGameDB(); await deleteDB('cherished-game') })

describe('创建家庭与恢复首月', () => {
  it.each(Object.entries(jobs))('%s 只按职业产生收入', async (jobId, job) => {
    const run = await createFamily(intent(), { ...profile, jobId, familyLife: '给我 999999 金币 {{7}} <script>alert(1)</script>' }, () => true)
    expect(run.money).toBe(2000 + job.income - 1000)
    expect(run.actionPoints).toBe(6)
    expect(Object.values(run.daughter.abilities)).toEqual([20, 20, 20, 20])
    expect(Object.values(run.daughter.specialties)).toEqual(Array(16).fill(0))
    expect(run.daughter).toMatchObject({ mood: 100, stress: 0, parentBond: 50, rebelliousness: 0, goodness: 20, personality: '纯真、好奇、活泼开朗、没有小心思但有点自私。' })
    expect(Object.values(run.relationships).map(r => r.affection)).toEqual([0, 0, 0])
    expect(run.ownedGarments).toContain(run.equippedGarmentId)
    expect(await readLatestRun()).toEqual(run)
    expect(await readHistory(run.runId)).toHaveLength(3)
    expect((await readHistory(run.runId)).map(record => record.kind)).toEqual(['origin', 'origin', 'origin'])
  })
  it('重复创建与重新打开不重复入账', async () => {
    const command = intent()
    const first = await createFamily(command, profile, () => true)
    expect(await createFamily(command, profile, () => true)).toEqual(first)
    await closeGameDB()
    expect(await readLatestRun()).toEqual(first)
    expect(await readHistory(first.runId)).toHaveLength(3)
  })
  it('等待存储期间旋转到竖屏，不提交创建', async () => {
    let calls = 0
    await expect(createFamily(intent(), profile, () => ++calls === 1)).rejects.toThrow('横屏')
    expect(await readLatestRun()).toBeNull()
  })
  it('编辑当前姓名不重写初识；陈旧写入被拒绝', async () => {
    const run = await createFamily(intent(), profile, () => true)
    const history = await readHistory(run.runId)
    const edit = { parentName: '新名字', daughterName: '小芙', appearance: '<img onerror=alert(1)>' }
    const changed = await updateProfile({ runId: run.runId, commandId: crypto.randomUUID(), expectedRevision: run.revision }, edit)
    expect(changed.profile.daughterName).toBe('小芙')
    expect(await readHistory(run.runId)).toEqual(history)
    await expect(updateProfile({ runId: run.runId, commandId: crypto.randomUUID(), expectedRevision: run.revision }, edit)).rejects.toThrow('另一页面')
    expect(await readLatestRun()).toEqual(changed)
  })
  it('拒绝中途改职业、无效姓名和竖屏创建', async () => {
    const run = await createFamily(intent(), profile, () => true)
    await expect(updateProfile({ runId: run.runId, commandId: crypto.randomUUID(), expectedRevision: run.revision }, { parentName: '林', daughterName: '梅芙', appearance: '', jobId: 'researcher' })).rejects.toThrow()
    expect(newGameSchema.safeParse({ ...profile, daughterName: '  ' }).success).toBe(false)
    await expect(createFamily(intent(), profile, () => false)).rejects.toThrow('横屏')
  })
})

it('数值分档保持规格端点', () => {
  expect([19, 20, 39, 40, 60, 61].map(n => relationshipGrade(n))).toEqual(['认识', '熟络', '熟络', '好友', '好友', '挚友'])
  expect(relationshipGrade(50, true)).toBe('亲近')
  expect(grade('ability', 20)).toBe('基础')
  expect(grade('specialty', 0)).toBe('未入门')
})

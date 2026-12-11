import { z } from 'zod'
import type { IDBPTransaction } from 'idb'
import { commandSchema, runSchema, type Command } from '../domain/state'
import { draftSchema } from '../domain/interaction'
import type { Checkpoint, SaveSnapshot } from '../domain/save'
import { AppError, storageError } from '../domain/errors'
import { gameDB } from './repository'
import { upgradeSavedGarment } from '../domain/readGarment'
import type { GarmentDesign } from '../domain/garment'

const stores = ['runs', 'history', 'facts', 'garments', 'designs', 'assets', 'commands', 'drafts', 'checkpoints'] as const
type DB = Awaited<ReturnType<typeof gameDB>> extends import('idb').IDBPDatabase<infer S> ? S : never
async function snapshot(tx: IDBPTransaction<DB, typeof stores, 'readonly' | 'readwrite'>, runId: string): Promise<SaveSnapshot> {
  const stored = await tx.objectStore('runs').get(runId)
  if (!stored) throw new AppError('RUN_MISSING', '找不到要保存的进度。')
  const run = runSchema.parse(stored)
  const range = IDBKeyRange.bound([runId], [runId, []])
  const [history, facts, garments, assets, commandReceipts, draft, designs] = await Promise.all([
    tx.objectStore('history').index('byRun').getAll(runId), tx.objectStore('facts').index('byRun').getAll(runId),
    tx.objectStore('garments').getAll(range), tx.objectStore('assets').getAll(range), tx.objectStore('commands').getAll(range),
    run.pendingInteractionId ? tx.objectStore('drafts').get([runId, run.pendingInteractionId]) : undefined,
    tx.objectStore('designs').getAll(range),
  ])
  if (run.pendingInteractionId && !draft) throw new AppError('INTERACTION_MISSING', '未结算互动缺失。')
  return { run, draft: draft ? draftSchema.parse(draft) : null, history, facts, garments, assets, commandReceipts, designs }
}
export async function captureSave(runId: string, checkpointId?: string): Promise<SaveSnapshot> {
  const tx = (await gameDB()).transaction(stores, 'readonly'); void tx.done.catch(() => {})
  try {
    const checkpoint = checkpointId ? await tx.objectStore('checkpoints').get(checkpointId) : undefined
    if (checkpointId && (!checkpoint || checkpoint.runId !== runId)) throw new AppError('INVALID_IMPORT', '检查点不存在或不属于该进度。')
    const data = checkpoint ? { ...checkpoint.snapshot, run: runSchema.parse(checkpoint.snapshot.run), draft: checkpoint.snapshot.draft ? draftSchema.parse(checkpoint.snapshot.draft) : null } : await snapshot(tx, runId)
    await tx.done; return { ...data, garments:data.garments.map(g=>({...g,design:upgradeSavedGarment(g.design) as GarmentDesign})), designs:data.designs.map(d=>({...d,design:upgradeSavedGarment(d.design) as GarmentDesign})) }
  } catch (error) { await tx.done.catch(() => {}); throw error instanceof DOMException ? storageError(error, '进度') : error }
}
export async function createCheckpoint(command: Command, input: string) {
  commandSchema.parse(command)
  const name = z.string().trim().min(1, '请为检查点命名。').max(80).parse(input)
  const tx = (await gameDB()).transaction(stores, 'readwrite'); void tx.done.catch(() => {})
  try {
    const existing = await tx.objectStore('checkpoints').get(command.commandId)
    if (existing) { if (existing.runId !== command.runId) throw new Error('检查点标识冲突。'); await tx.done; return existing }
    const data = await snapshot(tx, command.runId)
    if (data.run.revision !== command.expectedRevision) throw new AppError('STALE_REVISION', '另一页面已修改进度，请重新读取后保存检查点。')
    const checkpoint: Checkpoint = { id: command.commandId, runId: command.runId, name, createdAt: Date.now(), generation: 0, revoked: false, snapshot: data }
    await tx.objectStore('checkpoints').add(checkpoint); await tx.done; return checkpoint
  } catch (error) { try { tx.abort() } catch {} await tx.done.catch(() => {}); throw error instanceof DOMException ? storageError(error, '进度') : error }
}
export async function listCheckpoints(runId: string) {
  const tx = (await gameDB()).transaction('checkpoints', 'readonly'), rows = []
  let cursor = await tx.store.index('byRun').openCursor(runId)
  while (cursor) {
    const { snapshot, ...metadata } = cursor.value
    rows.push({ ...metadata, monthIndex: snapshot.run.monthIndex, phase: snapshot.run.phase })
    cursor = await cursor.continue()
  }
  await tx.done
  return rows.sort((a,b) => b.createdAt-a.createdAt)
}
export async function deleteRun(runId: string, revision: number) {
  const tx = (await gameDB()).transaction(stores, 'readwrite'); void tx.done.catch(() => {})
  try {
    const run = await tx.objectStore('runs').get(runId)
    if (!run) throw new AppError('RUN_MISSING', '这份存档已不存在。')
    if (run.revision !== revision) throw new AppError('STALE_REVISION', '另一页面已修改这份存档，请核对后重新删除。')
    const range = IDBKeyRange.bound([runId], [runId, []])
    for (const name of stores) {
      if (name === 'runs') await tx.objectStore(name).delete(runId)
      else if (name === 'checkpoints') {
        const checkpoints = tx.objectStore(name)
        for (const id of await checkpoints.index('byRun').getAllKeys(runId)) await checkpoints.delete(id)
      } else await tx.objectStore(name).delete(range)
    }
    await tx.done
  } catch (error) { try { tx.abort() } catch {} await tx.done.catch(() => {}); throw error instanceof DOMException ? storageError(error, '进度') : error }
}
export async function writeBranch(data: SaveSnapshot, source?: Pick<Checkpoint, 'id' | 'generation'>) {
  const tx = (await gameDB()).transaction(stores, 'readwrite'); void tx.done.catch(() => {})
  try {
    if (source && (await tx.objectStore('checkpoints').get(source.id))?.generation !== source.generation) throw new AppError('STALE_REVISION', '检查点中的互动已在另一页面撤销，请重新读档。')
    await tx.objectStore('runs').add(data.run)
    for (const row of data.history) await tx.objectStore('history').add(row)
    for (const row of data.facts) await tx.objectStore('facts').add(row)
    for (const row of data.garments) await tx.objectStore('garments').add(row)
    for (const row of data.designs) await tx.objectStore('designs').add(row)
    for (const row of data.assets) await tx.objectStore('assets').add(row)
    for (const row of data.commandReceipts) await tx.objectStore('commands').add(row)
    if (data.draft) await tx.objectStore('drafts').add(data.draft)
    await tx.done; return data.run
  } catch (error) { try { tx.abort() } catch {} await tx.done.catch(() => {}); throw error instanceof DOMException ? storageError(error, '进度') : error }
}

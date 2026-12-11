import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { commandSchema, garmentSchema, runSchema, type Asset, type Command, type Garment, type HistoryRecord, type RunState } from '../domain/state'
import { garmentPresets } from '../content/wardrobe/presets'
import { validateGarment } from '../domain/garment'
import { AppError, storageError } from '../domain/errors'
import { draftSchema, factSchema, type CommandResult, type InteractionDraft, type Fact } from '../domain/interaction'
import type { Checkpoint } from '../domain/save'
import { clearProposal } from '../domain/proposal'
import { acceptedDesignSchema, type AcceptedDesign } from '../domain/state'
import { modelRefs } from '../domain/modelRefs'

function retainRevokedNumbers({ snapshot }: Checkpoint, last: number) {
  if (snapshot.run.lastMessageNo === undefined && snapshot.draft) {
    const refs = modelRefs(snapshot.history, snapshot.draft)
    for (const m of snapshot.draft.messages) m.modelNo = refs.number('message', m.id)
  }
  snapshot.run.lastMessageNo = Math.max(last, snapshot.run.lastMessageNo ?? 0)
}

interface GameDB extends DBSchema {
  designs: { key: [string, string, number]; value: AcceptedDesign }
  runs: { key: string; value: RunState }
  history: { key: [string, string]; value: HistoryRecord; indexes: { byRun: string } }
  garments: { key: [string, string]; value: Garment }
  assets: { key: [string, string]; value: Asset }
  commands: { key: [string, string]; value: { runId: string; commandId: string; revision: number; result?: CommandResult | null } }
  drafts: { key: [string, string]; value: InteractionDraft }
  facts: { key: [string, string]; value: Fact; indexes: { byRun: string } }
  checkpoints: { key: string; value: Checkpoint; indexes: { byRun: string } }
}
let connection: Promise<IDBPDatabase<GameDB>> | undefined
export async function gameDB() {
  try {
  connection ??= openDB<GameDB>('cherished-game', 5, {
    upgrade(db, oldVersion, _, tx) {
      void tx.done.catch(()=>{})
      if(oldVersion<1) {
      db.createObjectStore('runs', { keyPath: 'runId' })
      db.createObjectStore('history', { keyPath: ['runId', 'recordId'] }).createIndex('byRun', 'runId')
      db.createObjectStore('garments', { keyPath: ['runId', 'garmentId'] })
      db.createObjectStore('assets', { keyPath: ['runId', 'assetId'] })
      db.createObjectStore('commands', { keyPath: ['runId', 'commandId'] })
      }
      if(oldVersion===1) {
        void (async()=>{
        let cursor=await tx.objectStore('garments').openCursor()
        while(cursor) {
          const old=cursor.value as unknown as {runId:string;garmentId:string;reference?:string;design?:unknown}
          if(!old.design && old.garmentId==='initial-dress' && old.reference==='maeve-base-v2') {
            await cursor.update({runId:old.runId,garmentId:old.garmentId,design:garmentPresets[0]!.design,source:{kind:'preset',templateId:'initial-dress'}})
          }
          cursor=await cursor.continue()
        }
        })().catch(()=>{try{tx.abort()}catch{/* A failed IDB request may already have aborted the upgrade. */}})
      }
      if(oldVersion<3) {
        db.createObjectStore('drafts', { keyPath: ['runId', 'id'] })
        db.createObjectStore('facts', { keyPath: ['runId', 'id'] }).createIndex('byRun', 'runId')
      }
      if(oldVersion<4) db.createObjectStore('checkpoints', { keyPath: 'id' }).createIndex('byRun', 'runId')
      if(oldVersion<5) db.createObjectStore('designs', { keyPath: ['runId', 'design.id', 'design.revision'] })
    },
    blocking() { void closeGameDB() },
  })
  return await connection
  } catch (error) { connection = undefined; throw error instanceof DOMException ? storageError(error, '进度') : error }
}
export async function closeGameDB() {
  const current = connection
  connection = undefined
  if (current) (await current).close()
}
export async function readLatestRun() {
  const rows = await (await gameDB()).getAll('runs')
  const latest = rows.sort((a, b) => b.savedAt - a.savedAt)[0]
  return latest ? runSchema.parse(latest) : null
}
export async function readGameProjection(runId?: string): Promise<{ run: RunState | null; draft: InteractionDraft | undefined }> {
  try {
    const tx = (await gameDB()).transaction(['runs', 'drafts'], 'readonly')
    void tx.done.catch(() => {})
    const stored = runId ? await tx.objectStore('runs').get(runId) : (await tx.objectStore('runs').getAll()).sort((a, b) => b.savedAt - a.savedAt)[0]
    const run = stored ? runSchema.parse(stored) : null
    const pending = run?.pendingInteractionId ? await tx.objectStore('drafts').get([run.runId, run.pendingInteractionId]) : undefined
    await tx.done
    const draft = pending ? draftSchema.parse(pending) : undefined
    if (run?.pendingInteractionId && !draft) throw new AppError('INTERACTION_MISSING', '未结算互动缺失，请恢复有效进度。')
    return { run, draft }
  } catch (error) { throw error instanceof DOMException ? storageError(error, '进度') : error }
}
export async function readHistory(runId: string) {
  return (await (await gameDB()).getAllFromIndex('history', 'byRun', runId)).sort((a,b)=>a.monthIndex-b.monthIndex || (a.revision??0)-(b.revision??0) || a.recordId.localeCompare(b.recordId))
}
export async function readAsset(runId: string, assetId: string) { return (await gameDB()).get('assets', [runId, assetId]) }
export async function readDraft(runId: string, id: string) {
  const row = await (await gameDB()).get('drafts', [runId, id])
  return row ? draftSchema.parse(row) : undefined
}
export async function readFacts(runId: string) {
  return (await (await gameDB()).getAllFromIndex('facts', 'byRun', runId)).map(row => factSchema.parse(row))
}
export async function readGarment(runId: string, garmentId: string): Promise<Garment> {
  const row=garmentSchema.parse(await (await gameDB()).get('garments',[runId,garmentId]))
  if(row.runId!==runId || row.garmentId!==garmentId)throw new Error('成衣资源引用不一致。')
  return {...row,design:validateGarment(row.design)}
}

type Change = { run: RunState; design?: AcceptedDesign; history?: HistoryRecord[]; garments?: Garment[]; asset?: Asset; draft?: InteractionDraft; deleteDraftId?: string; revokeDraftId?: string; revokeReplyId?: string; revokeProposal?: boolean; facts?: Fact[]; result?: CommandResult }
type Mutation = (current: RunState | undefined, draft: InteractionDraft | undefined) => Change
export type CommandOutcome = { run: RunState; result: CommandResult | null }
export async function commit(command: Command, change: Mutation, requireEmptyRuns = false): Promise<RunState> {
  return (await commitResult(command, change, requireEmptyRuns)).run
}
export async function commitResult(command: Command, change: Mutation, requireEmptyRuns = false, signal?: AbortSignal): Promise<CommandOutcome> {
  commandSchema.parse(command)
  const db = await gameDB()
  let tx
  try { tx = db.transaction(['runs', 'history', 'garments', 'designs', 'assets', 'commands', 'drafts', 'facts', 'checkpoints'], 'readwrite') }
  catch (error) { throw error instanceof DOMException ? storageError(error, '进度') : error }
  // Attach immediately: aborts must not become unhandled rejections while individual writes reject.
  const done = tx.done.catch(error => { throw error })
  void done.catch(() => {})
  const abort = () => { try { tx.abort() } catch {} }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    if (signal?.aborted) throw new AppError('REQUEST_CANCELLED', '已停止，回复未保存。')
    const receipt = await tx.objectStore('commands').get([command.runId, command.commandId])
    const stored = await tx.objectStore('runs').get(command.runId)
    const current = stored ? runSchema.parse(stored) : undefined
    if (receipt) {
      if (!current) throw new Error('命令回执缺少对应进度')
      await done
      return { run: current, result: receipt.result ?? null }
    }
    if ((current?.revision ?? 0) !== command.expectedRevision) throw new AppError('STALE_REVISION', '另一页面已修改进度，请重新载入后再操作。')
    if (requireEmptyRuns && await tx.objectStore('runs').count() !== 0) throw new Error('另一页面已经创建家庭，请重新读取进度。')
    const storedDraft = current?.pendingInteractionId ? await tx.objectStore('drafts').get([command.runId, current.pendingInteractionId]) : undefined
    const previous = storedDraft ? draftSchema.parse(storedDraft) : undefined
    const changes = change(current, previous)
    const next = runSchema.parse({ ...changes.run, revision: command.expectedRevision + 1, savedAt: Date.now() })
    if (next.runId !== command.runId) throw new Error('进度标识不一致')
    let last = current?.lastMessageNo ?? 0
    const previousNumbers = new Map(previous?.messages.map(m => [m.id, m.modelNo]))
    if (current && current.lastMessageNo === undefined) {
      const history = await tx.objectStore('history').index('byRun').getAll(current.runId)
      const refs = modelRefs(history, previous)
      last = refs.lastMessageNo
      for (const m of previous?.messages ?? []) previousNumbers.set(m.id, refs.number('message', m.id))
      if (previous && !changes.draft && !changes.deleteDraftId) changes.draft = previous
    }
    for (const messages of [changes.draft?.messages ?? [], ...(changes.history ?? []).filter(r => r.kind === 'interaction').map(r => r.messages)]) {
      for (const m of messages) m.modelNo = previousNumbers.get(m.id) ?? ++last
    }
    next.lastMessageNo = last
    if (changes.draft) {
      const draft = draftSchema.parse(changes.draft)
      if (draft.runId !== next.runId || draft.id !== next.pendingInteractionId) throw new Error('未结算互动引用不一致')
      await tx.objectStore('drafts').put(draft)
    }
    if (changes.deleteDraftId) {
      if (current?.pendingInteractionId !== changes.deleteDraftId || next.pendingInteractionId !== null) throw new Error('待清理互动引用不一致')
      await tx.objectStore('drafts').delete([next.runId, changes.deleteDraftId])
    }
    if (changes.revokeDraftId) {
      if (changes.revokeDraftId !== changes.deleteDraftId && !(changes.draft?.id === changes.revokeDraftId && changes.draft.mode === 'fixed')) throw new Error('撤销互动必须同步清理或替换当前草稿。')
      for (const receipt of await tx.objectStore('commands').getAll()) if (receipt.runId === next.runId && receipt.result?.kind === 'preview' && receipt.result.interactionId === changes.revokeDraftId) await tx.objectStore('commands').delete([receipt.runId, receipt.commandId])
      for (const checkpoint of await tx.objectStore('checkpoints').index('byRun').getAll(next.runId)) {
        if (checkpoint.snapshot.draft?.id !== changes.revokeDraftId) continue
        retainRevokedNumbers(checkpoint, last)
        if (checkpoint.snapshot.draft.context) checkpoint.snapshot.run.contextActivation.narrative = checkpoint.snapshot.draft.context.entry
        checkpoint.snapshot.draft = null
        checkpoint.snapshot.run.pendingInteractionId = null
        checkpoint.snapshot.commandReceipts = checkpoint.snapshot.commandReceipts.filter(r => !r.result || !('interactionId' in r.result) || r.result.interactionId !== changes.revokeDraftId)
        checkpoint.revoked = true; checkpoint.generation++
        await tx.objectStore('checkpoints').put(checkpoint)
      }
    }
    if (changes.revokeReplyId) {
      for (const checkpoint of await tx.objectStore('checkpoints').index('byRun').getAll(next.runId)) {
        const draft = checkpoint.snapshot.draft
        if (!draft || draft.id !== changes.draft?.id) continue
        const index = draft.messages.findIndex(message => message.id === changes.revokeReplyId)
        if (index < 0) continue
        retainRevokedNumbers(checkpoint, last)
        Object.assign(draft, clearProposal(draft)); delete draft.proposalContextId; delete draft.proposalOperationId; delete draft.proposalSettingsRevision; delete draft.settlementTrace
        draft.messages = draft.messages.slice(0, index); draft.contentRevision++
        delete draft.compression
        if (draft.context) {
          draft.context.requests = draft.context.requests.filter(request => draft.messages.some(message => message.id === request.activation.triggerWindow.currentUserMessageId) && (request.group !== 'settlement' || draft.messages[draft.messages.findIndex(m => m.id === request.activation.triggerWindow.currentUserMessageId) + 1]?.role === 'assistant'))
          checkpoint.snapshot.run.contextActivation.narrative = draft.context.requests.at(-1)?.activation.cursorAfter ?? draft.context.entry
        }
        checkpoint.snapshot.commandReceipts = checkpoint.snapshot.commandReceipts.filter(r => !r.result || !('interactionId' in r.result) || r.result.interactionId !== draft.id)
        checkpoint.revoked = true; checkpoint.generation++
        await tx.objectStore('checkpoints').put(checkpoint)
      }
    }
    if (changes.revokeProposal && changes.draft) {
      for (const checkpoint of await tx.objectStore('checkpoints').index('byRun').getAll(next.runId)) {
        if (checkpoint.snapshot.draft?.id !== changes.draft.id) continue
        checkpoint.snapshot.draft = clearProposal(checkpoint.snapshot.draft)
        checkpoint.snapshot.commandReceipts = checkpoint.snapshot.commandReceipts.filter(r => r.result?.kind !== 'preview' || r.result.interactionId !== changes.draft!.id)
        checkpoint.revoked = true; checkpoint.generation++
        await tx.objectStore('checkpoints').put(checkpoint)
      }
      for (const receipt of await tx.objectStore('commands').getAll()) if (receipt.runId === next.runId && receipt.result?.kind === 'preview' && receipt.result.interactionId === changes.draft.id) await tx.objectStore('commands').delete([receipt.runId, receipt.commandId])
    }
    for (const row of changes.history ?? []) await tx.objectStore('history').add(row)
    for (const row of changes.facts ?? []) {
      const fact = factSchema.parse(row)
      const source = changes.history?.find(record => record.recordId === fact.sourceRecordId && record.runId === fact.runId)
      if (fact.runId !== next.runId || source?.kind !== 'interaction' || fact.sourceMessageIds.some(id => !source.messages.some(message => message.id === id)) || fact.knownBy.some(id => !source.participantIds.includes(id))) throw new Error('事实来源或知情信息不一致')
      await tx.objectStore('facts').add(fact)
    }
    if (changes.design) {
      const row = acceptedDesignSchema.parse(changes.design)
      if (row.runId !== next.runId) throw new Error('设计不属于当前进度。')
      validateGarment(row.design)
      await tx.objectStore('designs').add(row)
    }
    for (const row of changes.garments ?? []) {
      const valid=garmentSchema.parse(row)
      if(valid.runId!==next.runId || !next.ownedGarments.includes(valid.garmentId))throw new Error('成衣所有权引用不一致。')
      validateGarment(valid.design)
      await tx.objectStore('garments').add(valid)
    }
    if (changes.asset) await tx.objectStore('assets').put(changes.asset)
    await tx.objectStore('runs').put(next)
    await tx.objectStore('commands').add({ runId: command.runId, commandId: command.commandId, revision: next.revision, result: changes.result ?? null })
    await done
    return { run: next, result: changes.result ?? null }
  } catch (error) {
    try { tx.abort() } catch { /* Transaction may already be aborted by IndexedDB. */ }
    await done.catch(() => {})
    if (signal?.aborted) throw new AppError('REQUEST_CANCELLED', '已停止，回复未保存。')
    throw error instanceof DOMException ? storageError(error, '进度') : error
  } finally { signal?.removeEventListener('abort', abort) }
}

// Recovery and cancellation have no player command to replay; clear live and checkpoint candidates together.
export async function clearCandidates(runId?: string, draftId?: string, operationId?: string, intermediateOnly = false) {
  const tx = (await gameDB()).transaction(['runs', 'drafts', 'checkpoints', 'commands'], 'readwrite')
  void tx.done.catch(() => {})
  const matches = (draft: InteractionDraft | null | undefined) => !!draft && draft.mode === 'ai' && (!runId || draft.runId === runId) && (!draftId || draft.id === draftId) && (!operationId || draft.proposalOperationId === operationId) && (!intermediateOnly || draft.stage === 'dialogue') && !!(draft.proposal || draft.settlementTrace)
  try {
    const revoked = new Set<string>()
    for (const draft of await tx.objectStore('drafts').getAll()) if (matches(draft)) {
      const run = await tx.objectStore('runs').get(draft.runId)
      if (!run || run.pendingInteractionId !== draft.id) continue
      await tx.objectStore('drafts').put(clearProposal(draft))
      await tx.objectStore('runs').put({ ...run, revision: run.revision + 1, savedAt: Date.now() })
      revoked.add(draft.id)
    }
    for (const checkpoint of await tx.objectStore('checkpoints').getAll()) if (matches(checkpoint.snapshot.draft)) {
      const draft = checkpoint.snapshot.draft!
      checkpoint.snapshot.draft = clearProposal(draft)
      checkpoint.snapshot.commandReceipts = checkpoint.snapshot.commandReceipts.filter(r => r.result?.kind !== 'preview' || r.result.interactionId !== draft.id)
      checkpoint.revoked = true; checkpoint.generation++
      await tx.objectStore('checkpoints').put(checkpoint); revoked.add(draft.id)
    }
    for (const receipt of await tx.objectStore('commands').getAll()) if (receipt.result?.kind === 'preview' && revoked.has(receipt.result.interactionId)) await tx.objectStore('commands').delete([receipt.runId, receipt.commandId])
    await tx.done
  } catch (error) {
    try { tx.abort() } catch {}
    await tx.done.catch(() => {})
    throw error instanceof DOMException ? storageError(error, '进度') : error
  }
}

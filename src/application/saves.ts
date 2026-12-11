import { ZodError } from 'zod'
import { AppError } from '../domain/errors'
import { checkStructure, invalidSave, portableSchema, saveLimits, validateSnapshot, type PortableSave, type SaveSnapshot } from '../domain/save'
import type { Asset } from '../domain/state'
import { captureSave, writeBranch } from '../persistence/saves'
import { gameDB, clearCandidates } from '../persistence/repository'
import { loadAiSettings } from '../persistence/ai-settings'
import { inspectAvatar } from './avatar'
import { restoreDraft } from './interaction'
import { validateContextState } from './context'
import { stopRequests } from '../ai/requestLifetime'
import { clearProposal } from '../domain/proposal'

async function checkAsset(asset: Asset) {
  await inspectAvatar(asset.blob)
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(asset.blob) } catch { return invalidSave('头像无法解码，导入未写入。') }
  try { if (bitmap.width > 4096 || bitmap.height > 4096) invalidSave('头像宽高不得超过 4096 像素。') } finally { bitmap.close() }
}
function checkFileSize(bytes: number) { if (bytes > saveLimits.bytes) invalidSave('存档超过 100 MiB；没有截断数据，请保留原文件。') }
function restoreSnapshot(data: SaveSnapshot) {
  if (!data.draft) return data
  data.draft = restoreDraft(data.run, data.draft, data.facts)
  if (data.draft.mode === 'ai' && data.draft.stage === 'dialogue') data.commandReceipts = data.commandReceipts.filter(r => r.result?.kind !== 'preview' || r.result.interactionId !== data.draft!.id)
  return data
}
async function decode(input: unknown): Promise<SaveSnapshot> {
  checkStructure(input)
  const data = portableSchema.parse(input), assets: Asset[] = []
  for (const asset of data.assets) {
    if (asset.base64.length > Math.ceil(5 * 1024 * 1024 / 3) * 4) invalidSave('头像超过 5 MiB。')
    let binary: string
    try { binary = atob(asset.base64) } catch { return invalidSave('头像 base64 编码无效。') }
    if (btoa(binary) !== asset.base64) invalidSave('头像 base64 编码不规范。')
    const row = { runId: asset.runId, assetId: asset.assetId, blob: new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))], { type: asset.mime }) }
    await checkAsset(row); assets.push(row)
  }
  const { format: _, schemaVersion: __, rulesetId: ___, contentVersion: ____, exportedAt: _____, ...snapshot } = data
  const checked = validateSnapshot({ ...snapshot, assets })
  validateContextState(checked)
  return restoreSnapshot(checked)
}
export async function inspectSave(text: string): Promise<PortableSave> {
  checkFileSize(new TextEncoder().encode(text).length)
  try {
    const input: unknown = JSON.parse(text)
    if (input && typeof input === 'object' && 'schemaVersion' in input && input.schemaVersion !== 1) throw new AppError('UNSUPPORTED_VERSION', '不支持这个存档版本，请保留原文件并使用匹配版本。')
    const checked = await decode(input)
    // Preview uses recalculated choices, never the file's claimed gains.
    return { ...portableSchema.parse(input), draft: checked.draft, commandReceipts: checked.commandReceipts }
  } catch (error) {
    if (error instanceof SyntaxError) invalidSave('文件不是有效 JSON，当前进度未改变。')
    if (error instanceof ZodError) invalidSave(`存档字段或版本无效：${error.issues[0]?.path.join('.') || '根节点'}。`)
    throw error
  }
}
export async function exportSave(runId: string, checkpointId?: string): Promise<string> {
  const data = validateSnapshot(await captureSave(runId, checkpointId))
  validateContextState(data)
  restoreSnapshot(data)
  if (data.draft?.mode === 'ai' && data.draft.proposal && data.draft.proposalSettingsRevision !== (await loadAiSettings()).revision) {
    data.draft = clearProposal(data.draft)
    data.commandReceipts = data.commandReceipts.filter(r => r.result?.kind !== 'preview' || r.result.interactionId !== data.draft!.id)
  }
  const assets: PortableSave['assets'] = []
  for (const asset of data.assets) {
    await checkAsset(asset)
    const bytes = new Uint8Array(await asset.blob.arrayBuffer()), chunks: string[] = []
    for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)))
    assets.push({ runId: asset.runId, assetId: asset.assetId, mime: asset.blob.type as PortableSave['assets'][number]['mime'], base64: btoa(chunks.join('')) })
  }
  const portable = portableSchema.parse({ format: 'my-cherished-save', schemaVersion: 1, rulesetId: 'demo-v1', contentVersion: 1, exportedAt: Date.now(), ...data, assets })
  const text = JSON.stringify(portable)
  checkFileSize(new TextEncoder().encode(text).length)
  return text
}
function branch(snapshot: SaveSnapshot, settingsRevision: number): SaveSnapshot {
  validateContextState(snapshot)
  const data = restoreSnapshot(structuredClone(snapshot)), runId = crypto.randomUUID(), oldDraft = data.draft
  data.run.runId = runId; data.run.savedAt = Date.now()
  for (const row of [...data.history, ...data.facts, ...data.designs, ...data.garments, ...data.assets, ...data.commandReceipts]) row.runId = runId
  for (const row of data.history) if (row.kind === 'interaction') for (const fact of row.settlement.facts) fact.runId = runId
  if (oldDraft) {
    for (const request of oldDraft.context?.requests ?? []) {
      const oldId = request.activation.contextRequestId
      request.activation.contextRequestId = crypto.randomUUID()
      if (oldDraft.proposalContextId === oldId) oldDraft.proposalContextId = request.activation.contextRequestId
    }
    const id = crypto.randomUUID(), candidate = oldDraft.preview?.id
    if (oldDraft.preview) {
      oldDraft.preview.id = crypto.randomUUID(); oldDraft.preview.recordId = crypto.randomUUID()
      for (const fact of oldDraft.preview.facts) fact.id = crypto.randomUUID()
      if (oldDraft.mode === 'ai') oldDraft.proposalSettingsRevision = settingsRevision
    }
    data.run.pendingInteractionId = id
    data.draft = restoreDraft(data.run, { ...oldDraft, id, runId }, data.facts)
    for (const receipt of data.commandReceipts) {
      const result = receipt.result
      if (result && 'interactionId' in result && result.interactionId === oldDraft.id) {
        result.interactionId = id
        if (result.kind === 'preview' && result.candidateId === candidate && data.draft.preview) result.candidateId = data.draft.preview.id
      }
    }
  }
  return validateSnapshot(data)
}
export async function importSave(data: PortableSave) {
  stopRequests()
  await clearCandidates(undefined, undefined, undefined, true)
  checkFileSize(new TextEncoder().encode(JSON.stringify(data)).length)
  const decoded = await decode(data)
  return writeBranch(branch(decoded, decoded.draft?.mode === 'ai' && decoded.draft.preview ? (await loadAiSettings()).revision : 0))
}
export async function loadCheckpoint(id: string) {
  stopRequests()
  await clearCandidates(undefined, undefined, undefined, true)
  const checkpoint = await (await gameDB()).get('checkpoints', id)
  if (!checkpoint) return invalidSave('检查点不存在。')
  const data = validateSnapshot(checkpoint.snapshot)
  const revision = data.draft?.mode === 'ai' && data.draft.preview ? (await loadAiSettings()).revision : 0
  if (data.draft?.mode === 'ai' && data.draft.preview && data.draft.proposalSettingsRevision !== revision) data.draft = clearProposal(data.draft)
  return writeBranch(branch(data, revision), checkpoint)
}

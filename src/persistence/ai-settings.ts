import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { defaultAiSettings, parseAiSettings, type AiSettings, type ModelConfig, type ModelGroup } from '../ai/settings'
import { AppError, storageError } from '../domain/errors'
import { stopRequests } from '../ai/requestLifetime'
import { clearCandidates } from './repository'

export type SettingsRecord = { revision: number; settings: AiSettings }
export type TokenSample = { baseline: number; actual?: number; output?: number; task: ModelGroup | 'memory' | 'connection' }
type Totals = { count: number; baseline: number; actual: number; recent: TokenSample[] }
interface SettingsDB extends DBSchema {
  settings: { key: string; value: SettingsRecord }
  tokenUsage: { key: string[]; value: Totals }
}
const tokenKey = (c: ModelConfig) => [new URL(c.endpointUrl).origin, c.protocol, c.model]
export async function tokenTotals(c: ModelConfig) {
  return (await settingsDB()).get('tokenUsage', tokenKey(c))
}
export async function saveTokenSample(c: ModelConfig, sample: TokenSample) {
  const tx = (await settingsDB()).transaction('tokenUsage', 'readwrite')
  void tx.done.catch(() => {})
  const key = tokenKey(c)
  const totals = await tx.store.get(key) ?? { count: 0, baseline: 0, actual: 0, recent: [] }
  if (sample.task !== 'connection' && sample.actual !== undefined && sample.actual > 0 && sample.baseline > 0) {
    totals.count++; totals.baseline += sample.baseline; totals.actual += sample.actual
  }
  totals.recent = [...totals.recent.slice(-31), sample]
  await tx.store.put(totals, key); await tx.done
}
let connection: Promise<IDBPDatabase<SettingsDB>> | undefined
function settingsDB() {
  connection ??= openDB<SettingsDB>('cherished-settings', 2, {
    upgrade(db, old) { if (old < 1) db.createObjectStore('settings'); if (old < 2) db.createObjectStore('tokenUsage') }, blocking() { void closeSettingsDB() },
  }).catch(error => { connection = undefined; throw storageError(error) })
  return connection
}
export async function closeSettingsDB() { const old = connection; connection = undefined; if (old) (await old).close() }
export async function loadAiSettings(): Promise<SettingsRecord> {
  try {
    const row = await (await settingsDB()).get('settings', 'ai')
    return row ? { revision: row.revision, settings: parseAiSettings(row.settings) } : { revision: 0, settings: defaultAiSettings() }
  } catch (error) { throw storageError(error) }
}
async function writeSettings(change: (current: SettingsRecord) => AiSettings): Promise<SettingsRecord> {
  stopRequests()
  const db = await settingsDB()
  const tx = db.transaction('settings', 'readwrite')
  void tx.done.catch(() => {})
  let saved = false
  try {
    const current = await tx.store.get('ai') ?? { revision: 0, settings: defaultAiSettings() }
    const next = { revision: current.revision + 1, settings: parseAiSettings(change(current)) }
    await tx.store.put(next, 'ai'); await tx.done; saved = true
    await clearCandidates()
    return next
  } catch (error) {
    try { tx.abort() } catch { /* IndexedDB may already have aborted. */ }
    await tx.done.catch(() => {})
    if (saved) throw new AppError('STORAGE_WRITE_FAILED', '模型设置已保存，但旧结算候选未能清理。旧候选不能确认；请恢复本地存储后重新读取互动。')
    throw storageError(error)
  }
}
export function saveAiSettings(input: unknown, expectedRevision: number) {
  const settings = parseAiSettings(input)
  return writeSettings(current => {
    if (current.revision !== expectedRevision) throw new AppError('STALE_REVISION', '另一页面已修改模型设置，请重新读取后再保存。')
    return settings
  })
}
export function clearApiKeys() {
  return writeSettings(current => {
    const settings = parseAiSettings(current.settings)
    settings.enabled = false
    if (settings.dialogue) settings.dialogue.apiKey = ''
    for (const group of [settings.settlement, settings.clothing]) if (group.mode === 'custom') group.config.apiKey = ''
    return settings
  })
}

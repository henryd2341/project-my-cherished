import { AppError } from '../domain/errors'

const active = new Map<string, { id: string; operationId: string; controller: AbortController }>()
const candidateLock = (id: string) => `cherished-candidate:${id}`
export async function candidateHasOwner(operationId: string) {
  if (typeof window === 'undefined') return [...active.values()].some(r => r.operationId === operationId)
  if (!navigator.locks) throw new AppError('AI_CONFIG_INVALID', '此浏览器不支持结算所需的跨页请求保护，请使用支持 Web Locks 的浏览器和 HTTPS 或 localhost。')
  return (await navigator.locks.query()).held?.some(lock => lock.name === candidateLock(operationId)) ?? false
}
const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('cherished-request-stop') : undefined
export function stopRequests(runId?: string, broadcast = true) {
  for (const [id, request] of active) if (!runId || id === runId) { request.controller.abort(); active.delete(id) }
  if (broadcast) channel?.postMessage(runId ?? null)
}
if (channel) channel.onmessage = event => { if (event.data === null || typeof event.data === 'string') stopRequests(event.data ?? undefined, false) }
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => stopRequests(undefined, false))
export function startRequest(runId: string) {
  stopRequests(runId)
  const operationId = crypto.randomUUID()
  const request = { id: operationId, operationId, controller: new AbortController() }
  active.set(runId, request)
  return {
    get requestId() { return request.id }, signal: request.controller.signal,
    async protectCandidate() {
      this.assertCurrent()
      if (typeof window === 'undefined') return
      if (!navigator.locks) throw new AppError('AI_CONFIG_INVALID', '此浏览器不支持结算所需的跨页请求保护，请使用支持 Web Locks 的浏览器和 HTTPS 或 localhost。')
      // Each operation owns its unique lock before writing; it is never reacquired after cancellation.
      await new Promise<void>((ready, reject) => {
        void navigator.locks.request(candidateLock(operationId), { signal: request.controller.signal }, async () => {
          ready()
          await new Promise<void>(done => {
            if (request.controller.signal.aborted) done()
            else request.controller.signal.addEventListener('abort', () => done(), { once: true })
          })
        }).catch(reject)
      })
      this.assertCurrent()
    },
    nextRequest() { this.assertCurrent(); request.id = crypto.randomUUID(); return request.id },
    assertCurrent(id = request.id) { if (request.controller.signal.aborted || active.get(runId)?.id !== id) throw new AppError('REQUEST_CANCELLED', '已停止；保留已保存的输入与完整回复，请手动重试。') },
    finish() { request.controller.abort(); if (active.get(runId)?.id === request.id) active.delete(runId) },
  }
}

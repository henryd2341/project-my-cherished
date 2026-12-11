import { defineStore } from 'pinia'
import { readonly, shallowRef } from 'vue'
import type { RunState } from '../domain/state'
import { readGameProjection, clearCandidates, type CommandOutcome } from '../persistence/repository'
import type { InteractionDraft } from '../domain/interaction'
import { candidateHasOwner, stopRequests } from '../ai/requestLifetime'
import { loadAiSettings } from '../persistence/ai-settings'
import { deleteRun } from '../persistence/saves'

export const useGameStore = defineStore('game', () => {
  const state = shallowRef<RunState | null>(null)
  const draft = shallowRef<InteractionDraft>()
  let reading = 0, published = 0
  async function publish(runId?: string) {
    const request = ++reading
    let next = await readGameProjection(runId)
    if (!state.value && next.draft?.stage === 'dialogue' && next.draft.proposal && next.draft.proposalOperationId && !await candidateHasOwner(next.draft.proposalOperationId)) {
      await clearCandidates(next.run!.runId, next.draft.id, next.draft.proposalOperationId, true); next = await readGameProjection(next.run!.runId)
    }
    if (next.draft?.mode === 'ai' && next.draft.proposal && next.draft.proposalSettingsRevision !== (await loadAiSettings()).revision) { await clearCandidates(next.run!.runId, next.draft.id, next.draft.proposalOperationId); next = await readGameProjection(next.run!.runId) }
    if (request < published || (state.value && next.run?.runId === state.value.runId && next.run.revision < state.value.revision)) return
    published = request; draft.value = next.draft; state.value = next.run
    // Tab selection is a convenience; denied session storage must not turn a committed write into a failure.
    try { if (next.run && typeof sessionStorage !== 'undefined') sessionStorage.setItem('cherished-run', next.run.runId) } catch {}
  }
  async function refresh(runId?: string) {
    let selected = runId ?? state.value?.runId
    try { selected ??= typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('cherished-run') ?? undefined : undefined } catch {}
    await publish(selected)
  }
  async function apply(operation: () => Promise<RunState>) { await publish((await operation()).runId) }
  async function applyCommand(operation: () => Promise<CommandOutcome>) {
    const outcome = await operation()
    await publish(outcome.run.runId)
    return outcome.result
  }
  async function select(runId: string) { stopRequests(); await clearCandidates(undefined, undefined, undefined, true); await publish(runId) }
  async function removeRun(runId: string, revision: number) {
    await deleteRun(runId, revision)
    stopRequests(runId)
    if (state.value?.runId === runId) { published = ++reading; draft.value = undefined; state.value = null }
    try { if (sessionStorage.getItem('cherished-run') === runId) sessionStorage.removeItem('cherished-run') } catch {}
  }
  return { run: readonly(state), draft: readonly(draft), refresh, select, apply, applyCommand, removeRun }
})

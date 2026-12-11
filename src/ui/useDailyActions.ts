import { nextTick, ref, useTemplateRef } from 'vue'
import { ZodError } from 'zod'
import { playEffect } from './audio'
import { dailyUnavailable, performDaily, type DailyAction } from '../application/daily'
import { useGameStore } from '../application/store'
import type { Command } from '../domain/state'

export function useDailyActions(landscape: () => boolean) {
  const store = useGameStore(), busy = ref(false), error = ref(''), feedback = ref('')
  const resultRegion = useTemplateRef<HTMLElement>('resultRegion')
  const reason = (action: DailyAction) => dailyUnavailable(store.run, action, landscape())?.message ?? ''
  let intent: { key: string; command: Command } | undefined
  function report(failure: unknown) { error.value = failure instanceof ZodError ? failure.issues.map(issue => issue.message).join('；') : failure instanceof Error ? failure.message : '未能保存，请重试。' }
  async function load() {
    if (busy.value) return
    busy.value = true; error.value = ''
    try { await store.refresh(); intent = undefined } catch (failure) { report(failure) } finally { busy.value = false }
  }
  async function act(action: DailyAction, event: MouseEvent) {
    if (event.detail > 1 || busy.value || !store.run || reason(action)) return
    const key = `${action.kind}:${action.id}`
    if (intent?.key !== key) intent = { key, command: { runId: store.run.runId, commandId: crypto.randomUUID(), expectedRevision: store.run.revision } }
    const command = intent.command
    busy.value = true; error.value = ''; feedback.value = ''
    try {
      const result = await store.applyCommand(() => performDaily(command, action, landscape))
      intent = undefined
      if (result?.kind === 'daily') { void playEffect('action-complete.ogg'); feedback.value = result.feedback; return result.feedback }
    } catch (failure) { report(failure) } finally {
      busy.value = false
      await nextTick(); resultRegion.value?.scrollIntoView({ block: 'nearest' })
    }
  }
  return { store, busy, error, feedback, reason, act, load }
}

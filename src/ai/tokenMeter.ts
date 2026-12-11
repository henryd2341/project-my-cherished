import { shallowRef } from 'vue'
import type { ModelRequest } from './adapter'
import type { ModelConfig } from './settings'
import { toolDefinitions } from './toolDefinitions'
import { tokenTotals, saveTokenSample, type TokenSample } from '../persistence/ai-settings'

export async function baselineTokens(request: ModelRequest) {
  const { countTokens } = await import('gpt-tokenizer/encoding/o200k_base')
  const count = (value: unknown) => value == null ? 0 : countTokens(typeof value === 'string' ? value : JSON.stringify(value), { disallowedSpecial: new Set() })
  let total = count(request.systemPrefix)
  for (const m of request.messages) {
    total += count(m.role) + count(m.providerOptions)
    if (typeof m.content === 'string') total += count(m.content)
    else for (const part of m.content) {
      if (part.type === 'text' || part.type === 'reasoning') total += count(part.text) + count(part.providerOptions)
      else if (part.type === 'tool-result') total += count(part.toolName) + count(part.toolCallId) + count('value' in part.output ? part.output.value : part.output.reason) + count(part.providerOptions)
      else total += count(part)
    }
  }
  for (const t of await toolDefinitions(request.tools)) total += count(t.name) + count(t.description) + count(t.inputSchema)
  return total
}

export async function estimateInput(request: ModelRequest, config?: ModelConfig) {
  const baseline = await baselineTokens(request)
  const totals = config ? await tokenTotals(config).catch(() => undefined) : undefined
  const coefficient = totals?.baseline ? totals.actual / totals.baseline : 1
  return { baseline, estimated: Math.round(baseline * coefficient), coefficient, samples: totals?.count ?? 0, calibrated: !!totals?.baseline }
}

type Reading = Partial<Awaited<ReturnType<typeof estimateInput>>> & { model: string; phase: 'sending' | 'done'; actual?: number; output?: number; warning?: string }
export const latestReading = shallowRef<Reading>()

export async function startMeter(config: ModelConfig, request: ModelRequest, signal: AbortSignal) {
  const reading: Reading = { model: config.model, phase: 'sending' }
  try { Object.assign(reading, await estimateInput(request, config)) } catch { reading.warning = '本地计数不可用。' }
  signal.throwIfAborted()
  latestReading.value = reading
  return async (actual?: number, output?: number) => {
    let warning = reading.warning
    if (reading.baseline !== undefined) {
      const sample: TokenSample = { baseline: reading.baseline, actual, output, task: request.task ?? 'connection' }
      try { await saveTokenSample(config, sample) } catch { warning = '本次计数未能留存在本机。' }
    }
    if (latestReading.value === reading) latestReading.value = { ...reading, actual, output, phase: 'done', warning }
  }
}

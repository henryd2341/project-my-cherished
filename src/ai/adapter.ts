import { APICallError, InvalidPromptError, ToolChoiceViolationError, TypeValidationError, JSONParseError, streamText, stepCountIs, type ModelMessage, type ToolSet, type TypedToolCall, type LanguageModelUsage } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { startMeter } from './tokenMeter'
import type { TokenSample } from '../persistence/ai-settings'
import { AppError } from '../domain/errors'
import { parseModelConfig, type ModelConfig } from './settings'

// Provider warnings may include service-supplied text; expose only our classified errors.
globalThis.AI_SDK_LOG_WARNINGS = false

export type ModelRequest = { task?: TokenSample['task']; systemPrefix?: string; messages: ModelMessage[]; tools?: ToolSet; toolChoice?: 'none'; maxOutputTokens: number }
export type ModelEvent =
  | { type: 'textDelta'; text: string }
  | { type: 'toolCallComplete'; call: TypedToolCall<ToolSet> }
  | { type: 'usage'; usage: Pick<LanguageModelUsage, 'inputTokens' | 'outputTokens' | 'totalTokens'> }
  | { type: 'completed'; messages: ModelMessage[] }
  | { type: 'failed'; error: AppError }

function requestError(error: unknown, signal: AbortSignal): AppError {
  if (signal.aborted) return new AppError('REQUEST_CANCELLED', '已停止；不会自动重试。已产生的服务商费用可能仍会计入。')
  if (error instanceof AppError) return error
  if (ToolChoiceViolationError.isInstance(error) && error.toolChoice.type === 'none') return new AppError('AI_BUDGET_EXCEEDED', '最终回复已禁用工具，模型仍要求调用；该调用未执行，请手动重试。')
  if (InvalidPromptError.isInstance(error) || TypeValidationError.isInstance(error) || JSONParseError.isInstance(error)) return new AppError('AI_RESPONSE_INVALID', '请求或响应格式与所选协议不符，请检查配置后重试。')
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 401 || error.statusCode === 403) return new AppError('AI_AUTH', '鉴权失败，请检查密钥及该模型的访问权限。')
    if (error.statusCode === 429) return new AppError('AI_RATE_LIMIT', '服务限流，请稍后手动重试。')
    if (error.statusCode && error.statusCode >= 500) return new AppError('AI_SERVER', '服务暂时故障，请稍后手动重试。')
    if (error.statusCode) return new AppError('AI_RESPONSE_INVALID', '服务拒绝了请求，请检查协议、模型及完整请求地址。')
  }
  return new AppError('AI_CONNECTION', '连接失败，请检查地址、网络和跨域支持，然后手动重试。')
}

function modelFor(config: ModelConfig, transport: typeof fetch) {
  const path = config.protocol === 'chat-completions' ? '/chat/completions' : config.protocol === 'responses' ? '/responses' : '/messages'
  const bridge: typeof fetch = async (input, init) => {
    if (String(input) !== `https://sdk.invalid${path}` || init?.method !== 'POST') throw new AppError('AI_CONFIG_INVALID', '拒绝协议以外的请求。')
    init.signal?.throwIfAborted()
    return transport(config.endpointUrl, { ...init, credentials: 'omit', redirect: 'error' })
  }
  if (config.protocol === 'anthropic-messages') {
    const host = new URL(config.endpointUrl).hostname
    const bearer = ['openrouter.ai', 'api.deepseek.com'].includes(host)
    return createAnthropic({ baseURL: 'https://sdk.invalid', ...(bearer ? { authToken: config.apiKey } : { apiKey: config.apiKey }), headers: host === 'api.anthropic.com' ? { 'anthropic-dangerous-direct-browser-access': 'true' } : undefined, fetch: bridge })(config.model)
  }
  const provider = createOpenAI({ baseURL: 'https://sdk.invalid', apiKey: config.apiKey, fetch: bridge })
  return config.protocol === 'responses' ? provider.responses(config.model) : provider.chat(config.model)
}

export async function* streamModel(input: ModelConfig, request: ModelRequest, signal: AbortSignal, transport: typeof fetch = fetch): AsyncGenerator<ModelEvent> {
  const lifetime = new AbortController()
  const requestSignal = AbortSignal.any([signal, lifetime.signal])
  let finishMeter: Awaited<ReturnType<typeof startMeter>> | undefined
  let usage: LanguageModelUsage | undefined
  try {
    const config = parseModelConfig(input)
    signal.throwIfAborted()
    if (Object.values(request.tools ?? {}).some(tool => tool.execute)) throw new AppError('AI_CONFIG_INVALID', '工具执行须由应用调度，不能交给 SDK 自动执行。')
    const measuredTransport: typeof fetch = async (url, init) => {
      finishMeter = await startMeter(config, request, init?.signal ?? requestSignal)
      return transport(url, init)
    }
    const result = streamText({
      model: modelFor(config, measuredTransport), messages: request.systemPrefix && config.protocol !== 'responses' ? [{ role: 'system', content: request.systemPrefix }, ...request.messages] : request.messages, allowSystemInMessages: true, tools: request.tools,
      toolChoice: request.toolChoice, maxOutputTokens: request.maxOutputTokens, maxRetries: 0, streamRetries: 0, stopWhen: stepCountIs(1),
      include: { rawChunks: config.protocol === 'chat-completions' },
      abortSignal: requestSignal, timeout: { totalMs: 120_000 },
      telemetry: { isEnabled: false, recordInputs: false, recordOutputs: false }, onError: () => {},
      experimental_download: async urls => {
        if (urls.length) throw new AppError('AI_CONFIG_INVALID', '当前文本请求不允许 SDK 下载远程附件。')
        return []
      },
      providerOptions: config.protocol === 'responses' ? { openai: { store: false, include: ['reasoning.encrypted_content'], ...(request.systemPrefix ? { instructions: request.systemPrefix } : {}) } } : undefined,
    })
    let finish = false
    let failure: AppError | undefined
    const calls: TypedToolCall<ToolSet>[] = []
    const wireIds = new Map<number, string>()
    for await (const event of result.stream) {
      if (signal.aborted) throw new AppError('REQUEST_CANCELLED', '已停止。')
      if (event.type === 'raw' && config.protocol === 'chat-completions') {
        // The SDK renames duplicate wire IDs; retain provider identity for replay/conflict checks.
        const chunk = event.rawValue as { choices?: { index: number; delta?: { tool_calls?: { index: number; id?: string | null }[] } }[] }
        for (const call of chunk?.choices?.find(c => c.index === 0)?.delta?.tool_calls ?? []) if (call.id != null) {
          if (!Number.isInteger(call.index) || !call.id || call.id.length > 200 || (wireIds.has(call.index) && wireIds.get(call.index) !== call.id)) throw new AppError('AI_RESPONSE_INVALID', '服务商工具调用身份不一致。')
          wireIds.set(call.index, call.id)
        }
      }
      if (event.type === 'text-delta' && !failure) yield { type: 'textDelta', text: event.text }
      if (event.type === 'tool-call') calls.push(event)
      if (event.type === 'error') failure = requestError(event.error, signal)
      if (event.type === 'abort') throw new AppError('REQUEST_CANCELLED', '请求已停止或超时，请手动重试。')
      if (event.type === 'finish') {
        usage = event.totalUsage
        if (event.finishReason === 'length') failure ??= new AppError('AI_TRUNCATED', '达到输出上限，回复不完整；不会作为成功结果保存。')
        else if (event.finishReason === 'content-filter') failure ??= new AppError('AI_CONTENT_FILTER', '服务商过滤了回复，请调整输入后重试。')
        else if (!['stop', 'tool-calls'].includes(event.finishReason)) failure ??= new AppError('AI_INCOMPLETE', '响应未正常结束，可能中途断流；请手动重试。')
        finish = true
      }
    }
    signal.throwIfAborted()
    if (failure) throw failure
    if (!finish) throw new AppError('AI_INCOMPLETE', '响应中途结束，未收到正常完成结果。')
    let messages: ModelMessage[] = await result.responseMessages
    if (config.protocol === 'chat-completions' && calls.length) {
      // The pinned SDK flushes complete tool calls in index order, not chunk arrival order.
      const ids = [...wireIds.entries()].sort(([a], [b]) => a - b).map(([, id]) => id)
      if (ids.length !== calls.length) throw new AppError('AI_RESPONSE_INVALID', '工具调用缺少可验证的服务商身份。')
      const mapping = new Map(calls.map((call, index) => [call.toolCallId, ids[index]!]))
      messages = messages.map(message => typeof message.content === 'string' ? message : { ...message, content: message.content.map(part => 'toolCallId' in part ? { ...part, toolCallId: mapping.get(part.toolCallId) ?? part.toolCallId } : part) } as ModelMessage)
      for (const call of calls) call.toolCallId = mapping.get(call.toolCallId)!
    }
    for (const call of calls) { signal.throwIfAborted(); yield { type: 'toolCallComplete', call } }
    signal.throwIfAborted()
    if (usage) yield { type: 'usage', usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens } }
    signal.throwIfAborted()
    yield { type: 'completed', messages }
  } catch (error) { yield { type: 'failed', error: requestError(error, signal) } }
  finally { lifetime.abort(); await finishMeter?.(usage?.inputTokens, usage?.outputTokens) }
}

import { expect, it, vi } from 'vitest'
import { tool, type ModelMessage } from 'ai'
import { z } from 'zod'
import { estimateInput, latestReading } from '../../src/ai/tokenMeter'
import { tokenTotals } from '../../src/persistence/ai-settings'
import { streamModel, type ModelEvent } from '../../src/ai/adapter'
import type { ModelConfig } from '../../src/ai/settings'
import { protocolEvents, queryEvents, streamResponse, type Protocol } from '../fixtures/ai-streams'

const protocols: Protocol[] = ['chat-completions', 'responses', 'anthropic-messages']
const config = (protocol: Protocol): ModelConfig => ({ protocol, model: 'exact/custom-model', apiKey: 'private-fixture', endpointUrl: 'https://example.com/a/custom/full-endpoint' })
const messages: ModelMessage[] = [{ role: 'system', content: '仅用于协议测试' }, { role: 'user', content: '你好' }]
it('wire identity follows tool index, not chunk arrival; native messages preserve the same pairing', async () => {
  const chunks = queryEvents('chat-completions', [{ id: 'wire-a', name: 'echo', arguments: '{"text":"A"}' }, { id: 'wire-b', name: 'echo', arguments: '{"text":"B"}' }]) as any[]
  const [a, b] = chunks[0].choices[0].delta.tool_calls
  chunks[0].choices[0].delta.tool_calls = [b, a]
  const events = await collectEvents(streamModel(config('chat-completions'), { messages, maxOutputTokens: 100, tools: { echo: tool({ inputSchema: z.object({ text: z.string() }) }) } }, new AbortController().signal, async () => streamResponse(chunks)))
  expect(events.filter(e => e.type === 'toolCallComplete').map(e => [e.call.toolCallId, e.call.input])).toEqual([['wire-a', { text: 'A' }], ['wire-b', { text: 'B' }]])
  const complete = events.find(e => e.type === 'completed')!
  expect(complete.messages[0]!.content).toEqual(expect.arrayContaining([expect.objectContaining({ toolCallId: 'wire-a', input: { text: 'A' } }), expect.objectContaining({ toolCallId: 'wire-b', input: { text: 'B' } })]))
})
it('null wire IDs in continuation chunks do not replace the declared identity', async () => {
  const chunks = protocolEvents('chat-completions', 'tool') as any[]
  for (const chunk of chunks) for (const call of chunk.choices?.[0]?.delta?.tool_calls ?? []) if (!call.id) call.id = null
  const events = await collectEvents(streamModel(config('chat-completions'), { messages, maxOutputTokens: 100, tools: { echo: tool({ inputSchema: z.object({ text: z.string() }) }) } }, new AbortController().signal, async () => streamResponse(chunks)))
  expect(events.at(-1)?.type).toBe('completed')
  expect(events.find(e => e.type === 'toolCallComplete')).toMatchObject({ call: { toolCallId: 'call-1', input: { text: '测试' } } })
})
async function collectEvents<T>(stream: AsyncIterable<T>): Promise<T[]> { const result: T[] = []; for await (const event of stream) result.push(event); return result }
async function collect(protocol: Protocol, transport: typeof fetch, signal = new AbortController().signal) {
  return collectEvents(streamModel(config(protocol), { messages, maxOutputTokens: 64 }, signal, transport))
}

it.each(protocols)('%s 实际 SDK UTF-8 分块、多 data 行、完整URL与一次请求', async protocol => {
  const transport = vi.fn<typeof fetch>(async () => streamResponse(protocolEvents(protocol), 1))
  const events = await collect(protocol, transport)
  expect(events.filter(e => e.type === 'textDelta').map(e => e.text).join('')).toBe('测试')
  expect(events.at(-1)?.type).toBe('completed')
  expect(events.find(e => e.type === 'usage')).toMatchObject({ usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } })
  expect(transport).toHaveBeenCalledTimes(1)
  const [url, init] = transport.mock.calls[0]!
  expect(url).toBe(config(protocol).endpointUrl)
  expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', method: 'POST' })
  const body = JSON.parse(init!.body as string)
  expect(body.model).toBe('exact/custom-model')
  if (protocol === 'responses') { expect(body.store).toBe(false); expect(body.previous_response_id).toBeUndefined() }
  const headers = new Headers(init?.headers)
  expect(headers.get(protocol === 'anthropic-messages' ? 'x-api-key' : 'authorization')).toBe(protocol === 'anthropic-messages' ? 'private-fixture' : 'Bearer private-fixture')
})

it.each(protocols)('%s 截断及异常EOF不成为完成', async protocol => {
  const length = await collect(protocol, async () => streamResponse(protocolEvents(protocol, 'length')))
  expect(length.at(-1)).toMatchObject({ type: 'failed', error: { code: 'AI_TRUNCATED' } })
  const events = protocolEvents(protocol)
  const withoutTerminal = protocol === 'chat-completions' ? events.slice(0, -2) : protocol === 'anthropic-messages' ? events.slice(0, -1) : events.slice(0, -1)
  const eof = await collect(protocol, async () => streamResponse(withoutTerminal))
  expect(eof.at(-1)).toMatchObject({ type: 'failed', error: { code: 'AI_INCOMPLETE' } })
  expect(eof.some(e => e.type === 'completed')).toBe(false)
})

it.each(protocols)('%s 完整工具参数、call ID及原生续接保留opaque', async protocol => {
  const transport = vi.fn<typeof fetch>(async () => streamResponse(protocolEvents(protocol, 'tool')))
  const tools = { echo: tool({ description: '只读回声', inputSchema: z.object({ text: z.string() }) }) }
  const events = await collectEvents(streamModel(config(protocol), { messages, tools, maxOutputTokens: 100 }, new AbortController().signal, transport))
  const call = events.find(e => e.type === 'toolCallComplete')
  expect(call).toMatchObject({ call: { toolCallId: 'call-1', toolName: 'echo', input: { text: '测试' } } })
  const complete = events.find(e => e.type === 'completed')
  expect(complete).toBeDefined()
  if (!complete) return
  const next: ModelMessage[] = [...messages, ...complete.messages, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call-1', toolName: 'echo', output: { type: 'text', value: '只读结果' } }] }]
  await collectEvents(streamModel(config(protocol), { messages: next, tools, maxOutputTokens: 64 }, new AbortController().signal, transport))
  expect(transport).toHaveBeenCalledTimes(2)
  const body = JSON.parse(transport.mock.calls[1]![1]!.body as string)
  if (protocol === 'chat-completions') expect(body.messages).toContainEqual({ role: 'tool', tool_call_id: 'call-1', content: '只读结果' })
  else if (protocol === 'responses') {
    expect(body.previous_response_id).toBeUndefined()
    expect(body.input).toContainEqual(expect.objectContaining({ type: 'function_call_output', call_id: 'call-1', output: '只读结果' }))
    expect(JSON.stringify(body.input)).toContain('opaque-fixture')
  } else {
    expect(JSON.stringify(body.messages)).toContain('"tool_use_id":"call-1"')
    expect(JSON.stringify(body.messages)).toContain('opaque-fixture')
  }
})

it.each([401, 403, 429, 500, 503])('HTTP %s 不重试、不暴露服务错误或密钥', async status => {
  const transport = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error: { message: 'private-fixture', type: 'error' } }), { status, headers: { 'Content-Type': 'application/json' } }))
  for (const protocol of protocols) {
    const result = await collect(protocol, transport)
    expect(result.at(-1)).toMatchObject({ type: 'failed', error: { code: status < 429 ? 'AI_AUTH' : status === 429 ? 'AI_RATE_LIMIT' : 'AI_SERVER' } })
    expect(JSON.stringify(result)).not.toContain('private-fixture')
  }
  expect(transport).toHaveBeenCalledTimes(3)
})

it('Messages 两个已定服务采用 Bearer，而非双份鉴权', async () => {
  for (const endpointUrl of ['https://openrouter.ai/api/v1/messages', 'https://api.deepseek.com/anthropic/v1/messages']) {
    const transport = vi.fn<typeof fetch>(async () => streamResponse(protocolEvents('anthropic-messages')))
    await collectEvents(streamModel({ ...config('anthropic-messages'), endpointUrl }, { messages, maxOutputTokens: 64 }, new AbortController().signal, transport))
    const headers = new Headers(transport.mock.calls[0]![1]!.headers)
    expect(headers.get('authorization')).toBe('Bearer private-fixture')
    expect(headers.has('x-api-key')).toBe(false)
  }
})

it('原生 Anthropic 显式允许浏览器访问，兼容服务不附加该标头', async () => {
  for (const host of ['api.anthropic.com', 'example.com']) {
    const transport = vi.fn<typeof fetch>(async () => streamResponse(protocolEvents('anthropic-messages')))
    const events = await collectEvents(streamModel({ ...config('anthropic-messages'), endpointUrl: `https://${host}/v1/messages` }, { messages, maxOutputTokens: 64 }, new AbortController().signal, transport))
    expect(events.at(-1)?.type).toBe('completed')
    const headers = new Headers(transport.mock.calls[0]![1]!.headers)
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe(host === 'api.anthropic.com' ? 'true' : null)
    expect(headers.get('anthropic-version')).toBe('2023-06-01')
  }
})

it('停止传播到底层请求且没有后续事件或自动重试', async () => {
  const controller = new AbortController()
  let lowSignal: AbortSignal | null | undefined
  const transport = vi.fn<typeof fetch>(async (_, init) => {
    lowSignal = init?.signal
    return new Response(new ReadableStream({ start(stream) { init?.signal?.addEventListener('abort', () => stream.error(new DOMException('aborted', 'AbortError'))) } }), { headers: { 'Content-Type': 'text/event-stream' } })
  })
  const promise = collect('chat-completions', transport, controller.signal)
  await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce())
  controller.abort()
  const events = await promise
  expect(lowSignal?.aborted).toBe(true)
  expect(events.at(-1)).toMatchObject({ type: 'failed', error: { code: 'REQUEST_CANCELLED' } })
  expect(transport).toHaveBeenCalledOnce()
})

it('开始前取消不会请求；网络异常不伪称 CORS，也不自动重试', async () => {
  const transport = vi.fn<typeof fetch>(async () => { throw new TypeError('fetch failed private-fixture') })
  const signal = AbortSignal.abort()
  expect((await collect('responses', transport, signal)).at(-1)).toMatchObject({ type: 'failed', error: { code: 'REQUEST_CANCELLED' } })
  expect(transport).not.toHaveBeenCalled()
  const result = await collect('responses', transport)
  expect(result.at(-1)).toMatchObject({ type: 'failed', error: { code: 'AI_CONNECTION' } })
  expect(JSON.stringify(result)).not.toContain('private-fixture')
  expect(transport).toHaveBeenCalledOnce()
})

it('拒绝附带自动执行器的工具', async () => {
  const execute = vi.fn(async () => 'unexpected')
  const transport = vi.fn<typeof fetch>()
  const events: ModelEvent[] = await collectEvents(streamModel(config('chat-completions'), { messages, maxOutputTokens: 64, tools: { echo: tool({ inputSchema: z.object({ text: z.string() }), execute }) } }, new AbortController().signal, transport))
  expect(events.at(-1)).toMatchObject({ type: 'failed', error: { code: 'AI_CONFIG_INVALID' } })
  expect(transport).not.toHaveBeenCalled(); expect(execute).not.toHaveBeenCalled()
})

it('完整工具调用之间取消后，不再发出后续工具或成功事件', async () => {
  const controller = new AbortController()
  const chunks = protocolEvents('chat-completions', 'tool')
  chunks.splice(3, 0, { id: 'chat-test', choices: [{ index: 0, delta: { tool_calls: [{ index: 1, id: 'call-2', type: 'function', function: { name: 'echo', arguments: '{"text":"第二个"}' } }] }, finish_reason: null }] })
  const events: ModelEvent[] = []
  const tools = { echo: tool({ inputSchema: z.object({ text: z.string() }) }) }
  for await (const event of streamModel(config('chat-completions'), { messages, tools, maxOutputTokens: 100 }, controller.signal, async () => streamResponse(chunks))) {
    events.push(event)
    if (event.type === 'toolCallComplete') controller.abort()
  }
  expect(events.filter(event => event.type === 'toolCallComplete')).toHaveLength(1)
  expect(events.some(event => event.type === 'completed' || event.type === 'usage')).toBe(false)
  expect(events.at(-1)).toMatchObject({ type: 'failed', error: { code: 'REQUEST_CANCELLED' } })
})

it('SDK 不可绕过配置目标自动下载消息中的远程附件', async () => {
  const transport = vi.fn<typeof fetch>()
  const download = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected download'))
  try {
    const events = await collectEvents(streamModel(config('chat-completions'), { messages: [{ role: 'user', content: [{ type: 'file', data: new URL('https://unconfigured.example/private.pdf'), mediaType: 'application/pdf' }] }], maxOutputTokens: 64 }, new AbortController().signal, transport))
    expect(events.at(-1)).toMatchObject({ type: 'failed', error: { code: 'AI_CONFIG_INVALID' } })
    expect(download).not.toHaveBeenCalled(); expect(transport).not.toHaveBeenCalled()
  } finally { download.mockRestore() }
})

it.each(protocols)('%s 流中错误后不自动恢复且不会产出完整回复', async protocol => {
  const error = protocol === 'responses'
    ? { type: 'error', sequence_number: 1, code: 'server_error', message: 'private-fixture' }
    : { ...(protocol === 'anthropic-messages' ? { type: 'error' } : {}), error: { type: 'server_error', message: 'private-fixture' } }
  const events = protocolEvents(protocol)
  const transport = vi.fn<typeof fetch>(async () => streamResponse([...events.slice(0, 2), error, ...events.slice(2)]))
  const result = await collect(protocol, transport)
  expect(result.at(-1)?.type).toBe('failed')
  expect(result.some(e => e.type === 'completed')).toBe(false)
  expect(JSON.stringify(result)).not.toContain('private-fixture')
  expect(transport).toHaveBeenCalledOnce()
})

it('离线 o200k 标尺与每次服务回报配对；缺报、连通测试及其他模型不参与校准', async () => {
  const c = { ...config('chat-completions'), model: 'calibration-fixture' }
  const request = { task: 'dialogue' as const, messages: [{ role: 'user' as const, content: 'お誕生日おめでとう' }], maxOutputTokens: 32 }
  const fresh = await estimateInput(request, c)
  expect(fresh).toMatchObject({ baseline: 9, estimated: 9, samples: 0, calibrated: false })
  const invoke = async (usage: boolean, task: 'dialogue' | 'connection' = 'dialogue') => {
    const transport = vi.fn(async () => streamResponse(protocolEvents('chat-completions').filter(e => usage || !e.usage)))
    const events = await collectEvents(streamModel(c, { ...request, task }, new AbortController().signal, transport))
    expect(events.at(-1)?.type).toBe('completed'); expect(transport).toHaveBeenCalledTimes(1)
  }
  await invoke(false)
  expect(latestReading.value?.actual).toBeUndefined()
  await invoke(true, 'connection')
  expect((await estimateInput(request, c)).calibrated).toBe(false)
  await invoke(true)
  expect(latestReading.value).toMatchObject({ estimated: 9, actual: 5, output: 2, phase: 'done' })
  expect(await estimateInput(request, c)).toMatchObject({ baseline: 9, estimated: 5, samples: 1, calibrated: true })
  expect((await estimateInput(request, { ...c, protocol: 'responses' })).calibrated).toBe(false)
  expect((await estimateInput(request, { ...c, model: 'different' })).calibrated).toBe(false)
  const unused = vi.fn<typeof fetch>()
  const blocked = await collectEvents(streamModel(c, { ...request, messages: [] }, new AbortController().signal, unused))
  expect(blocked.at(-1)?.type).toBe('failed'); expect(unused).not.toHaveBeenCalled()
  const stored = await tokenTotals(c)
  expect(stored!.recent).toHaveLength(3)
  expect(JSON.stringify(stored)).not.toContain('お誕生日'); expect(JSON.stringify(stored)).not.toContain(c.apiKey)
})

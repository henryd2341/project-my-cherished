import type { ModelConfig } from '../../src/ai/settings'

export type Protocol = ModelConfig['protocol']
export function protocolEvents(protocol: Protocol, mode: 'text' | 'tool' | 'length' = 'text'): Record<string, unknown>[] {
  const tool = mode === 'tool'
  if (protocol === 'chat-completions') {
    const chunk = (delta: unknown, finish_reason: string | null = null) => ({ id: 'chat-test', object: 'chat.completion.chunk', created: 1, model: 'fixture-model', choices: [{ index: 0, delta, finish_reason }] })
    return [
      chunk({ role: 'assistant' }),
      ...(tool ? [chunk({ tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'echo', arguments: '{"text":' } }] }), chunk({ tool_calls: [{ index: 0, function: { arguments: '"测试"}' } }] })] : [chunk({ content: '测' }), chunk({ content: '试' })]),
      chunk({}, mode === 'length' ? 'length' : tool ? 'tool_calls' : 'stop'),
      { id: 'chat-test', choices: [], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } },
    ]
  }
  if (protocol === 'responses') {
    return [
      { type: 'response.created', response: { id: 'resp-1', model: 'fixture-model', created_at: 1 } },
      ...(tool ? [
        { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'rs-1', encrypted_content: null } },
        { type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'rs-1', encrypted_content: 'opaque-fixture' } },
        { type: 'response.output_item.added', output_index: 1, item: { type: 'function_call', id: 'fc-1', call_id: 'call-1', name: 'echo', arguments: '' } },
        { type: 'response.function_call_arguments.delta', output_index: 1, item_id: 'fc-1', delta: '{"text":' },
        { type: 'response.function_call_arguments.delta', output_index: 1, item_id: 'fc-1', delta: '"测试"}' },
        { type: 'response.output_item.done', output_index: 1, item: { type: 'function_call', id: 'fc-1', call_id: 'call-1', name: 'echo', arguments: '{"text":"测试"}', status: 'completed' } },
      ] : [
        { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'msg-1' } },
        { type: 'response.output_text.delta', output_index: 0, item_id: 'msg-1', delta: '测试' },
        { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'msg-1' } },
      ]),
      { type: mode === 'length' ? 'response.incomplete' : 'response.completed', response: { incomplete_details: mode === 'length' ? { reason: 'max_output_tokens' } : null, usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } } },
    ]
  }
  return [
    { type: 'message_start', message: { id: 'msg-1', type: 'message', role: 'assistant', model: 'fixture-model', content: [], usage: { input_tokens: 5, output_tokens: 0 } } },
    ...(tool ? [
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '核对测试参数' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'opaque-fixture' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'call-1', name: 'echo', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"text":' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"测试"}' } },
      { type: 'content_block_stop', index: 1 },
    ] : [
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '测试' } },
      { type: 'content_block_stop', index: 0 },
    ]),
    { type: 'message_delta', delta: { stop_reason: mode === 'length' ? 'max_tokens' : tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ]
}

export function sseText(events: Record<string, unknown>[], multiline = false) {
  return ': heartbeat\r\n\r\n' + events.map(event => (event.type ? `event: ${event.type}\r\n` : '') + JSON.stringify(event, null, multiline ? 2 : undefined).split('\n').map(line => `data: ${line}\r\n`).join('') + '\r\n').join('')
}
export function streamResponse(events: Record<string, unknown>[], byteSize = 11) {
  const bytes = new TextEncoder().encode(sseText(events, true))
  let offset = 0
  return new Response(new ReadableStream<Uint8Array>({ pull(controller) { if (offset >= bytes.length) controller.close(); else { controller.enqueue(bytes.slice(offset, offset + byteSize)); offset += byteSize } } }), { headers: { 'Content-Type': 'text/event-stream' } })
}
export function queryEvents(protocol: Protocol, calls: { id: string; name: string; arguments: string }[]) {
  if (protocol === 'chat-completions') return [
    { id: 'chat-query', object: 'chat.completion.chunk', created: 1, model: 'fixture-model', choices: [{ index: 0, delta: { role: 'assistant', tool_calls: calls.map((call, index) => ({ index, id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } })) }, finish_reason: null }] },
    { id: 'chat-query', object: 'chat.completion.chunk', created: 1, model: 'fixture-model', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
  ]
  if (protocol === 'responses') return [
    ...protocolEvents(protocol, 'tool').slice(0, 3),
    ...calls.flatMap((call, i) => [
      { type: 'response.output_item.added', output_index: i + 1, item: { type: 'function_call', id: `fc-${i}`, call_id: call.id, name: call.name, arguments: '' } },
      { type: 'response.function_call_arguments.delta', output_index: i + 1, item_id: `fc-${i}`, delta: call.arguments },
      { type: 'response.output_item.done', output_index: i + 1, item: { type: 'function_call', id: `fc-${i}`, call_id: call.id, name: call.name, arguments: call.arguments, status: 'completed' } },
    ]),
    protocolEvents(protocol).at(-1)!,
  ]
  return [
    ...protocolEvents(protocol, 'tool').slice(0, 5),
    ...calls.flatMap((call, i) => [
      { type: 'content_block_start', index: i + 1, content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} } },
      { type: 'content_block_delta', index: i + 1, delta: { type: 'input_json_delta', partial_json: call.arguments } },
      { type: 'content_block_stop', index: i + 1 },
    ]),
    ...protocolEvents(protocol, 'tool').slice(-2),
  ]
}

import { z } from 'zod'
import { AppError } from '../domain/errors'

export const protocols = { 'chat-completions': 'Chat Completions', responses: 'Responses', 'anthropic-messages': 'Anthropic Messages' } as const
export const modelGroups = { dialogue: '对话', settlement: '结算与记忆整理', clothing: '服装' } as const
export type ModelGroup = keyof typeof modelGroups
const configShape = z.object({ protocol: z.enum(['chat-completions', 'responses', 'anthropic-messages']), endpointUrl: z.string().max(2048), apiKey: z.string().max(4096), model: z.string().max(200) }).strict()
export type ModelConfig = z.infer<typeof configShape>
const groupSchema = z.discriminatedUnion('mode', [z.object({ mode: z.literal('inherit') }).strict(), z.object({ mode: z.literal('custom'), config: configShape }).strict()])
const settingsSchema = z.object({ enabled: z.boolean(), dialogue: configShape.nullable(), settlement: groupSchema, clothing: groupSchema }).strict()
export type AiSettings = z.infer<typeof settingsSchema>
export const emptyModel = (): ModelConfig => ({ protocol: 'chat-completions', endpointUrl: '', apiKey: '', model: '' })
export const defaultAiSettings = (): AiSettings => ({ enabled: false, dialogue: null, settlement: { mode: 'inherit' }, clothing: { mode: 'inherit' } })

export function parseModelConfig(input: unknown): ModelConfig {
  const parsed = configShape.safeParse(input)
  if (!parsed.success) throw new AppError('AI_CONFIG_INVALID', '模型配置格式无效。')
  const config = parsed.data
  if (!config.apiKey.trim() || !config.model.trim() || /[\r\n]/.test(config.apiKey)) throw new AppError('AI_CONFIG_INVALID', '请完整填写模型 ID、密钥及请求地址。')
  validateEndpoint(config.endpointUrl, config.apiKey)
  return config
}

function validateEndpoint(endpointUrl: string, apiKey: string) {
  let url: URL
  try { url = new URL(endpointUrl) } catch { throw new AppError('AI_CONFIG_INVALID', '请填写完整 HTTPS 请求地址。') }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || [...url.searchParams.keys()].some(key => /key|token|auth|secret|credential|signature/i.test(key))) {
    throw new AppError('AI_CONFIG_INVALID', '地址须为 HTTPS，不得包含用户名、密码、片段或密钥查询参数。')
  }
  let decoded = endpointUrl
  try { decoded = decodeURIComponent(decoded) } catch { throw new AppError('AI_CONFIG_INVALID', '请求地址编码无效。') }
  if (apiKey && decoded.includes(apiKey)) throw new AppError('AI_CONFIG_INVALID', '请把密钥放在密钥栏，不要放入请求地址。')
}

export function parseAiSettings(input: unknown): AiSettings {
  const parsed = settingsSchema.safeParse(input)
  if (!parsed.success) throw new AppError('AI_CONFIG_INVALID', '三组模型设置格式无效。')
  const settings = parsed.data
  const configs = [settings.dialogue, ...[settings.settlement, settings.clothing].map(group => group.mode === 'custom' ? group.config : null)]
  for (const config of configs) if (config?.endpointUrl) validateEndpoint(config.endpointUrl, config.apiKey)
  if (settings.enabled) {
    parseModelConfig(settings.dialogue)
    for (const group of [settings.settlement, settings.clothing]) if (group.mode === 'custom') parseModelConfig(group.config)
  }
  return settings
}

export function resolveModel(settings: AiSettings, group: ModelGroup): ModelConfig {
  const valid = parseAiSettings(settings)
  if (!valid.enabled) throw new AppError('AI_DISABLED', 'AI 已关闭；需要连接测试时请先启用并填写配置。')
  const selected = group === 'dialogue' ? valid.dialogue : valid[group].mode === 'custom' ? valid[group].config : valid.dialogue
  return parseModelConfig(selected)
}

export const servicePresets = {
  openrouter: { name: 'OpenRouter', 'chat-completions': 'https://openrouter.ai/api/v1/chat/completions', responses: 'https://openrouter.ai/api/v1/responses', 'anthropic-messages': 'https://openrouter.ai/api/v1/messages' },
  deepseek: { name: 'DeepSeek', 'chat-completions': 'https://api.deepseek.com/chat/completions', responses: 'https://api.deepseek.com/responses', 'anthropic-messages': 'https://api.deepseek.com/anthropic/v1/messages' },
} as const

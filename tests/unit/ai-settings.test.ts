import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { defaultAiSettings, parseAiSettings, parseModelConfig, resolveModel } from '../../src/ai/settings'
import { clearApiKeys, closeSettingsDB, loadAiSettings, saveAiSettings } from '../../src/persistence/ai-settings'

const config = { protocol: 'chat-completions' as const, endpointUrl: 'https://example.com/custom/chat/completions', model: 'my-model/exact-id', apiKey: 'fixture-secret' }
beforeEach(async () => { vi.restoreAllMocks(); await closeSettingsDB(); await deleteDB('cherished-settings') })

it('启用需要完整配置，继承整组，自定义不回退', () => {
  expect(() => parseAiSettings({ ...defaultAiSettings(), enabled: true })).toThrow()
  const settings = parseAiSettings({ ...defaultAiSettings(), enabled: true, dialogue: config })
  expect(resolveModel(settings, 'clothing')).toEqual(config)
  expect(() => parseAiSettings({ ...settings, clothing: { mode: 'custom', config: { ...config, apiKey: '' } } })).toThrow()
  expect(() => resolveModel(defaultAiSettings(), 'dialogue')).toThrow()
})

it.each(['http://example.com/api', 'https://user:pass@example.com/api', 'https://example.com/api#key', 'https://example.com/api?api_key=secret', 'https://example.com/api?token=secret'])('拒绝不安全 URL %s', endpointUrl => {
  expect(() => parseModelConfig({ ...config, endpointUrl })).toThrow()
})

it('完整 URL 保持不变且不泄露实际密钥到 query/path', () => {
  expect(parseModelConfig(config)).toEqual(config)
  expect(() => parseModelConfig({ ...config, endpointUrl: 'https://example.com/fixture-secret' })).toThrow()
  expect(parseModelConfig({ ...config, endpointUrl: 'https://example.com/api?api-version=2026-01-01' }).endpointUrl).toContain('api-version')
})

it('独立库保存、陈旧覆盖拒绝、清除所有组密钥并关闭AI', async () => {
  expect((await loadAiSettings()).settings).toEqual(defaultAiSettings())
  const input = { ...defaultAiSettings(), enabled: true, dialogue: config, clothing: { mode: 'custom' as const, config: { ...config, apiKey: 'another-fixture' } } }
  const saved = await saveAiSettings(input, 0)
  expect(saved.revision).toBe(1)
  expect(await loadAiSettings()).toEqual(saved)
  await expect(saveAiSettings(input, 0)).rejects.toMatchObject({ code: 'STALE_REVISION' })
  const cleared = await clearApiKeys()
  expect(cleared.settings.enabled).toBe(false)
  expect(JSON.stringify(cleared)).not.toContain('fixture')
  await expect(saveAiSettings(input, 1)).rejects.toMatchObject({ code: 'STALE_REVISION' })
})

it('禁用时也不能把密钥存入 URL；失败事务保留旧设置', async () => {
  expect(() => parseAiSettings({ ...defaultAiSettings(), dialogue: { ...config, endpointUrl: 'https://example.com/?api_key=secret' } })).toThrow()
  const original = await saveAiSettings({ ...defaultAiSettings(), dialogue: config }, 0)
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('fixture only', 'QuotaExceededError') })
  await expect(clearApiKeys()).rejects.toMatchObject({ code: 'STORAGE_FULL' })
  expect(await loadAiSettings()).toEqual(original)
})

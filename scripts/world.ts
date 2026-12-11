import { worldBlockSchema, type WorldBlock } from '../src/domain/context'

export function extractWorld(source: string): { blocks: WorldBlock[]; warnings: string[] } {
  const blocks: WorldBlock[] = [], warnings: string[] = [], ids = new Set<string>()
  const text = source.replace(/<!--[\s\S]*?-->/g, '')
  let position = 0
  const fail = (reason: string): never => { throw new Error(`WORLD 内容错误：${reason}`) }
  while (position < text.length) {
    const start = text.indexOf('<', position)
    if (start < 0) break
    const opening = /^<([a-z][a-z0-9_]*)(\s[^<>]*?)?>/.exec(text.slice(start))
    if (!opening) fail('非法或多余标签。')
    const id = opening![1]!, attributes = opening![2] ?? '', values = new Map<string, string | true>()
    let rest = attributes
    while (rest.trim()) {
      const attribute = /^\s+([a-z][a-zA-Z_]*)(?:=(?:"([^"<>]*)"|'([^'<>]*)'|([^\s<>"']+)))?/.exec(rest)
      if (!attribute) fail(`${id} 属性语法无效。`)
      const key = attribute![1]!, value = attribute![2] ?? attribute![3] ?? attribute![4] ?? true
      if (!['constant', 'priority', 'keywords', 'adhere', 'cooldown'].includes(key) || values.has(key)) fail(`${id} 存在未知或重复属性 ${key}。`)
      values.set(key, value); rest = rest.slice(attribute![0].length)
    }
    if (values.has('constant') && values.get('constant') !== true) fail(`${id} 的 constant 必须为裸属性。`)
    const number = (key: string, optional = false) => {
      const value = values.get(key)
      if (value === undefined && optional) return 0
      if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) return fail(`${id}.${key} 必须是数字。`)
      const n = Number(value)
      if (key !== 'priority' && (!Number.isSafeInteger(n) || n < 0)) fail(`${id}.${key} 必须是非负安全整数。`)
      return n
    }
    const constant = values.has('constant'), keywords = values.get('keywords')
    if (keywords !== undefined && typeof keywords !== 'string') fail(`${id}.keywords 需要关键词文本。`)
    const words = typeof keywords === 'string' ? keywords.split(/\s+/).filter(Boolean) : []
    if (!constant && !words.length) fail(`${id} 既非常驻，也没有关键词。`)
    const bodyStart = start + opening![0].length, closing = text.indexOf('<', bodyStart), endTag = `</${id}>`
    if (closing < 0 || !text.startsWith(endTag, closing)) fail(`${id} 缺少同名闭合标签，或出现嵌套标签。`)
    if (ids.has(id)) fail(`${id} 重复。`)
    const block = worldBlockSchema.parse({ id, constant, priority: number('priority'), keywords: words, adhere: number('adhere', true), cooldown: number('cooldown', true), sourceOrder: blocks.length, template: `<${id}>${text.slice(bodyStart, closing)}</${id}>` })
    if (constant && (block.adhere || block.cooldown)) warnings.push(`${id} 为常驻块，忽略 adhere/cooldown 期限。`)
    blocks.push(block); ids.add(id); position = closing + endTag.length
  }
  if (!blocks.length) fail('没有内容块。')
  return { blocks, warnings }
}

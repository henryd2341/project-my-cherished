export function parsePointer(path: string): string[] {
  if (!path) return []
  if (!path.startsWith('/') || /~(?![01])/.test(path)) throw new Error('路径必须是合法 JSON Pointer。')
  const parts = path.slice(1).split('/').map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
  if (parts.some(part => ['__proto__', 'constructor', 'prototype'].includes(part))) throw new Error('禁止原型路径段。')
  return parts
}

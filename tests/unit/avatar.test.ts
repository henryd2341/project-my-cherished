import { describe, expect, it } from 'vitest'
import { inspectAvatar } from '../../src/application/avatar'

describe('上传边界', () => {
  it('拒绝 SVG、伪装图片、空文件和超限文件', async () => {
    for (const file of [new Blob(['<svg/>'], { type: 'image/png' }), new Blob(), new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' })]) {
      await expect(inspectAvatar(file)).rejects.toThrow()
    }
  })
  it('拒绝 PNG 动画而不依赖后缀', async () => {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10]
    const chunk = [0, 0, 0, 8, 97, 99, 84, 76, ...Array(12).fill(0)]
    await expect(inspectAvatar(new Blob([new Uint8Array([...signature, ...chunk])], { type: 'image/png' }))).rejects.toThrow('动画')
  })
})

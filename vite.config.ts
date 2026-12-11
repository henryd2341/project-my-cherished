import { defineConfig } from 'vitest/config'
import { relative } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { worldPlugin } from './scripts/worldPlugin'

export default defineConfig(({ command }) => ({
  plugins: [vue(),worldPlugin(), {
    name: 'author-reference-is-not-game-art', enforce: 'pre',
    load(id) {
      if (id.replaceAll('\\','/').includes('/docs/design/references/')) this.error('立绘参考仅供离线制作，游戏只能导入已拆分的像素层。')
      const path = relative(import.meta.dirname, id).replaceAll('\\', '/')
      if (command === 'build' && /^(docs|\.scratch)\//.test(path)) this.error(`游戏构建不能导入制作目录：${path}`)
    },
  }],
  // Keep Vite's stock deny list when adding the author-only art directory.
  server: { fs: { deny: ['.env','.env.*','*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc','.yarnrc.yml','**/.git/**','**/docs/design/references/**'] } },
  optimizeDeps: { include: ['@ai-sdk/openai', '@ai-sdk/anthropic'] },
  test: { include: ['tests/unit/**/*.test.ts'], setupFiles: ['tests/setup.ts'] },
}))

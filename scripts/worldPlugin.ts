import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { extractWorld } from './world'
import { compileWorldTemplate } from '../src/ai/worldTemplate'

export function worldPlugin():Plugin {
  const id='virtual:cherished-world',file=fileURLToPath(new URL('../src/content/WORLD.md',import.meta.url))
  return {
    name:'cherished-world',
    resolveId(source){if(source===id)return '\0'+id},
    load(source){
      if(source!=='\0'+id)return
      this.addWatchFile(file)
      const {blocks,warnings}=extractWorld(readFileSync(file,'utf8'))
      for(const block of blocks)compileWorldTemplate(block.template)
      for(const warning of warnings)this.warn(warning)
      return `export default ${JSON.stringify(blocks)}`
    },
  }
}

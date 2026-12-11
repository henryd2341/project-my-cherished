import { Liquid } from 'liquidjs'
import { z } from 'zod'
import { promptViewSchema, type PromptRuntimeView } from './promptView'

export const escapePrompt = (input: unknown) => String(input ?? '').replace(/[&<>]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;' })[c]!)
const denied = (): never => { throw new Error('作者模板不能访问文件。') }
const engine = new Liquid({ strictVariables: true, strictFilters: true, ownPropertyOnly: true, lenientIf: false, outputEscape: escapePrompt, relativeReference: false, fs: { exists: async () => denied(), existsSync: denied, readFile: async () => denied(), readFileSync: denied, resolve: denied } })
export function compileWorldTemplate(source: string) {
  const pathPattern = /^[a-zA-Z_]\w*(?:(?:\.[a-zA-Z_]\w*)|(?:\[[01]\]))*$/
  const scope: Record<string,z.core.$ZodType> = {}, stack: { kind: 'for'|'if'; local?: string }[] = []
  const unwrap = (node:z.core.$ZodType):z.core.$ZodType => node instanceof z.ZodNullable ? unwrap(node.unwrap()) : node
  const path = (expression:string): z.core.$ZodType => {
    if (!pathPattern.test(expression)) throw new Error(`不支持的模板表达式：${expression}`)
    const parts = expression.replace(/\[([01])\]/g, '.$1').split('.')
    let node:z.core.$ZodType = Object.hasOwn(scope, parts[0]!) ? scope[parts.shift()!]! : promptViewSchema
    for(const key of parts) {
      if (['constructor','__proto__','prototype'].includes(key)) throw new Error('禁止模板原型访问。')
      node=unwrap(node)
      if(node instanceof z.ZodObject && Object.hasOwn(node.shape,key)) node=node.shape[key]
      else if(node instanceof z.ZodRecord && z.safeParse(node.keyType,key).success) node=node.valueType
      else if(node instanceof z.ZodTuple && /^[01]$/.test(key)) node=node.def.items[Number(key)]!
      else throw new Error(`模板字段不存在：${expression}`)
    }
    return node
  }
  const tokens=/{{([\s\S]*?)}}|{%([\s\S]*?)%}/g
  for(const token of source.matchAll(tokens)) {
    if(token[1]!==undefined){path(token[1].trim());continue}
    const tag=token[2]!.trim(), loop=/^for ([a-zA-Z_]\w*) in (.+)$/.exec(tag), condition=/^if (.+)$/.exec(tag)
    if(loop){
      const name=loop[1]!, collection=unwrap(path(loop[2]!))
      if(Object.hasOwn(scope,name)||Object.hasOwn(promptViewSchema.shape,name)||['__proto__','constructor','prototype'].includes(name))throw new Error('循环变量重复或遮蔽根字段。')
      if(collection instanceof z.ZodArray)scope[name]=collection.element
      else if(collection instanceof z.ZodRecord)scope[name]=z.tuple([z.string(),collection.valueType])
      else throw new Error('for 只能遍历声明的集合。')
      stack.push({kind:'for',local:name})
    }else if(condition){path(condition[1]!);stack.push({kind:'if'})}
    else if(tag==='endfor'||tag==='endif'){const entry=stack.pop();if(entry?.kind!==tag.slice(3))throw new Error('模板条件或循环闭合错误。');if(entry.local)delete scope[entry.local]}
    else throw new Error(`不支持的模板标签：${tag}`)
  }
  if(stack.length || /{{|{%|}}|%}/.test(source.replace(tokens,'')))throw new Error('模板表达式未正确闭合。')
  const parsed=engine.parse(source)
  return (view:PromptRuntimeView) => engine.renderSync(parsed, promptViewSchema.parse(view), {templateLimit:100_000}) as string
}

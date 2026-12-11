import { asSchema, type ToolSet } from 'ai'

export function toolDefinitions(tools?: ToolSet) {
  return Promise.all(Object.entries(tools ?? {}).map(async ([name, tool]) => ({
    name, description: tool.description ?? '', inputSchema: await asSchema(tool.inputSchema).jsonSchema,
  })))
}

import { z } from 'zod'
import { pose } from '../content/wardrobe/pose'
import { validateGarment, type GarmentDesign } from '../domain/garment'
import { draftSchema, decodeParts, readDressBlock } from '../domain/garmentDraft'
import type { Command } from '../domain/state'
import { AppError } from '../domain/errors'
import { startRequest } from '../ai/requestLifetime'
import { resolveModel } from '../ai/settings'
import { loadAiSettings } from '../persistence/ai-settings'
import { captureSave } from '../persistence/saves'
import { commit, commitResult, readGameProjection } from '../persistence/repository'
import { contextInput, fitContext } from './context'
import { mergeParts, replacementSchema, type PartEdit } from './editParts'
import type { SaveSnapshot } from '../domain/save'
import { requireGameWrite } from './game'

export type DressCandidate = { runId: string; runRevision: number; settingsRevision: number; design: GarmentDesign; edit?: PartEdit }
const previews = new WeakMap<DressCandidate,DressCandidate>()
function preview(candidate:DressCandidate) {
  previews.set(candidate,structuredClone(candidate))
  return candidate
}
function newDesign(value:unknown) {
  const parsed=draftSchema.safeParse(value)
  if(!parsed.success)throw new AppError('GARMENT_INVALID','服装图层格式无效：'+parsed.error.issues[0]?.path.join('.'))
  return validateGarment({...parsed.data,parts:decodeParts(parsed.data.parts),id:crypto.randomUUID(),revision:1})
}
export async function previewDressBlock(command:Command, text:string, landscape:()=>boolean) {
  const data=await readGameProjection(command.runId)
  requireGameWrite(data.run??undefined,landscape())
  if(data.run!.revision!==command.expectedRevision)throw new AppError('STALE_REVISION','进度已改变，请重新预览。')
  let value=readDressBlock(text)
  if(value && typeof value==='object' && ('id' in value || 'revision' in value)){
    // A shared design starts a new local lineage; it cannot replace an existing ID.
    const {id,revision,...draft}=validateGarment(value)
    value=draft
  }
  return preview({runId:command.runId,runRevision:command.expectedRevision,settingsRevision:(await loadAiSettings()).revision,design:newDesign(value)})
}
function latestDesign(data: SaveSnapshot, id: string) {
  return data.designs.filter(row => row.design.id === id).sort((a,b) => b.design.revision - a.design.revision)[0]?.design
}
export function requestDress(command: Command, description: string, landscape: () => boolean, transport: typeof fetch = fetch, displayedSettings?: number) {
  return generate(command, description, landscape, transport, displayedSettings)
}
export function requestPartEdit(command: Command, edit: PartEdit, instruction: string, landscape: () => boolean, transport: typeof fetch = fetch, displayedSettings?: number) {
  return generate(command, instruction, landscape, transport, displayedSettings, { ...edit, selected: [...edit.selected] })
}
async function generate(command: Command, description: string, landscape: () => boolean, transport: typeof fetch, displayedSettings?: number, edit?: PartEdit): Promise<DressCandidate> {
  const text = z.string().trim().min(1, '请先描述想要的裙子。').max(4000).parse(description)
  const lifetime = startRequest(command.runId)
  try {
    const data = await captureSave(command.runId)
    requireGameWrite(data.run, landscape())
    if (command.expectedRevision !== data.run.revision) throw new AppError('STALE_REVISION', '进度已改变，请重新读取。')
    const base = edit && latestDesign(data, edit.designId)
    if (edit && (!base || base.revision !== edit.baseRevision)) throw new AppError('STALE_REVISION', '设计版本已过期，请重新读取。')
    const schema = edit ? replacementSchema(edit) : draftSchema
    const settings = await loadAiSettings(), config = resolveModel(settings.settings, 'clothing')
    if (displayedSettings !== undefined && displayedSettings !== settings.revision) throw new AppError('STALE_REVISION', '服装模型设置已变更，请核对新目标后再生成。')
    const input = contextInput(data, 'clothing', lifetime.requestId)
    input.messages = [{ id: crypto.randomUUID(), role: 'user', speakerId: 'parent', speakerName: '定制要求', text, createdAt: Date.now() }]
    input.task.activity = '广场定制连衣裙'; input.task.location = 'windmill_square'
    input.task.allowedResults = [
      '返回一个完整的 Markdown json 代码块。128×256 像素、左上为原点；每个部件用 {x,y,legend,rows} 字符网格，行等宽，. 透明，其他单个英数字符映射到 [R,G,B,A]（整数 0–255）。每个部件独用调色板；无袖可用 null。coverage 和 seams 是包含两端的矩形，必须完全不透明。只供试穿，不调用提交工具。',
      ...(edit ? ['只替换所选部件，不能更改其他字段。'] : ['按描述设计新的连衣裙，不要只替换颜色。不要提供id、revision或脚本。']),
    ]
    input.task.details = { pose, outputSchema: z.toJSONSchema(schema), ...(edit ? { currentDesign: base, selectedPartIds: edit.selected } : {}) }
    const built = await fitContext(input, { maxInputBytes: 256 * 1024, maxOutputTokens: 16384 })
    const { streamModel } = await import('../ai/adapter')
    lifetime.assertCurrent()
    let prepared = false
    const { run: saved } = await commitResult(command, run => {
      lifetime.assertCurrent(); requireGameWrite(run, landscape())
      prepared = true
      return { run: { ...run, contextActivation: { ...run.contextActivation, clothing: built.snapshot.cursorAfter } } }
    }, false, lifetime.signal)
    if (!prepared) throw new AppError('STALE_REVISION', '此请求已处理，不重复生成。')
    const valid = async () => {
      const [latest, current] = await Promise.all([loadAiSettings(), readGameProjection(command.runId)])
      lifetime.assertCurrent(); requireGameWrite(current.run ?? undefined, landscape())
      if (current.run!.revision !== saved.revision || latest.revision !== settings.revision) throw new AppError('STALE_REVISION', '定制期间进度或设置已变更，本次候选已丢弃。')
    }
    await valid()
    let output = '', bytes = 0, completed = false
    const encoder = new TextEncoder()
    for await (const event of streamModel(config, built.request, lifetime.signal, transport)) {
      lifetime.assertCurrent()
      if (event.type === 'failed') throw event.error
      if (event.type === 'toolCallComplete') throw new AppError('GARMENT_INVALID', '服装生成不能调用工具。')
      if (event.type === 'textDelta') {
        bytes += encoder.encode(event.text).length
        if (bytes > 2 * 1024 * 1024) throw new AppError('GARMENT_INVALID', '服装响应超过 2 MiB。')
        output += event.text
      }
      if (event.type === 'completed') completed = true
    }
    await valid()
    if (!completed) throw new AppError('AI_INCOMPLETE', '服装响应未完成。')
    const value=readDressBlock(output)
    const design=edit&&base?mergeParts(base,edit,value):newDesign(value)
    return preview({runId:saved.runId,runRevision:saved.revision,settingsRevision:settings.revision,design,...(edit?{edit}:{})})
  } finally { lifetime.finish() }
}

export async function acceptDress(command: Command, candidate: DressCandidate, landscape: () => boolean) {
  const approved=previews.get(candidate)
  if(!approved)throw new AppError('GARMENT_INVALID','请先预览，再确认提交这份设计。')
  candidate=approved
  const settings = await loadAiSettings()
  if (candidate.runId !== command.runId || candidate.runRevision !== command.expectedRevision || candidate.settingsRevision !== settings.revision || candidate.design.revision !== (candidate.edit?.baseRevision ?? 0) + 1) throw new AppError('STALE_REVISION', '候选已过期，请重新生成。')
  let design = candidate.design
  if (candidate.edit) {
    const edit = candidate.edit, base = latestDesign(await captureSave(command.runId), edit.designId)
    if (!base || base.revision !== edit.baseRevision) throw new AppError('STALE_REVISION', '设计版本已过期。')
    design = mergeParts(base, edit, { designId: base.id, baseRevision: base.revision, replacements: Object.fromEntries(edit.selected.map(id => [id, candidate.design.parts[id]])) })
  }
  return commit(command, run => {
    requireGameWrite(run, landscape())
    return { run, design: { runId: run.runId, design } }
  })
}

// This local tool is invoked by the confirmation button, never offered to the generating model.
export const submitGarmentDesign = {name:'submit_garment_design',execute:acceptDress} as const

export async function purchaseDesign(command: Command, designId: string, revision: number, landscape: () => boolean) {
  const data = await captureSave(command.runId)
  const latest = latestDesign(data, designId)
  return commit(command, run => {
    requireGameWrite(run, landscape())
    if (!latest || latest.revision !== revision || data.run.revision !== run.revision) throw new AppError('STALE_REVISION', '只能购买已接受的当前设计版本，请重新读取。')
    if (data.garments.some(g => g.source.kind === 'custom' && g.source.designId === designId && g.source.revision === revision)) throw new Error('此版本已经购买。')
    if (run.money < 500) throw new Error('金币不足，需要 500 币。')
    const garmentId = crypto.randomUUID()
    return { run: { ...run, money: run.money - 500, ownedGarments: [...run.ownedGarments, garmentId] }, garments: [{ runId: run.runId, garmentId, design: latest, source: { kind: 'custom', designId, revision } }] }
  })
}

export async function copyGarmentToDesign(command: Command, garmentId: string, landscape: () => boolean) {
  const data = await captureSave(command.runId), garment = data.garments.find(g => g.garmentId === garmentId)
  return commit(command, run => {
    requireGameWrite(run, landscape())
    if (!garment || !run.ownedGarments.includes(garmentId)) throw new Error('只能从自己的成衣复制改款。')
    const design = { ...garment.design, id: command.commandId, revision: 1, name: garment.design.name.slice(0, 75) + ' · 改款' }
    return { run, design: { runId: run.runId, design } }
  })
}

import { abilities, specialties, initialPersonality, initialSavings, livingCost, monthlyActionPoints, jobs, npcNames } from '../content/rules'
import { introductions } from '../content/introductions'
import { newGameSchema, profileEditSchema, type Command, type RunState } from '../domain/state'
import { commit } from '../persistence/repository'
import { prepareAvatar } from './avatar'
import { garmentPresets } from '../content/wardrobe/presets'
import { AppError } from '../domain/errors'
import { initialActivation } from '../domain/context'

export function requireLandscape(landscape: boolean) {
  if (!landscape) throw new AppError('LANDSCAPE_REQUIRED', '请转为横屏后再进行养成操作。')
}
export function gameWriteError(run: Pick<RunState, 'pendingInteractionId' | 'phase'> | null | undefined, landscape: boolean): AppError | null {
  if (!landscape) return new AppError('LANDSCAPE_REQUIRED', '请转为横屏后再进行养成操作。')
  if (!run) return new AppError('RUN_MISSING', '找不到当前进度。')
  if (run.pendingInteractionId) return new AppError('INTERACTION_PENDING', '请先结束或放弃未结算互动，再进行养成操作。')
  if (run.phase === 'review') return new AppError('READ_ONLY', '半年养成已经结束；仍可回看记录、设置和读档。')
  return null
}
export function requireGameWrite(run: RunState | undefined, landscape: boolean): asserts run is RunState {
  const error = gameWriteError(run, landscape)
  if (error) throw error
}
export async function createFamily(command: Command, input: unknown, landscape: () => boolean, avatar?: Blob, requireEmptyRuns = true) {
  requireLandscape(landscape())
  const profile = newGameSchema.parse(input)
  avatar = avatar ? await prepareAvatar(avatar) : undefined
  const avatarAssetId = avatar ? crypto.randomUUID() : 'default-parent'
  return commit(command, current => {
    requireLandscape(landscape())
    if (current) throw new Error('家庭已经创建，不能覆盖当前进度。')
    const history = introductions(command.runId, profile.daughterName)
    const run: RunState = {
      runId: command.runId, revision: 1, rulesetId: 'demo-v1', contentVersion: 1, savedAt: Date.now(),
      narrationPreferences: { customGuide: '' }, contextActivation: initialActivation(),
      profile: { ...profile, avatarAssetId }, monthIndex: 0, phase: 'month_setup',
      money: initialSavings + jobs[profile.jobId].income - livingCost, actionPoints: monthlyActionPoints,
      daughter: {
        abilities: Object.fromEntries(Object.keys(abilities).map(id => [id, 20])) as RunState['daughter']['abilities'],
        specialties: Object.fromEntries(Object.keys(specialties).map(id => [id, 0])) as RunState['daughter']['specialties'],
        stress: 0, mood: 100, parentBond: 50, rebelliousness: 0, goodness: 20, personality: initialPersonality, personalitySourceIds: [], parentBondNotes: '', parentBondSourceIds: [],
      },
      relationships: Object.fromEntries(Object.keys(npcNames).map(id => [id, { affection: 0, notes: '', sourceIds: history.filter(row => row.participantIds.includes(id)).map(row => row.recordId) }])) as RunState['relationships'],
      ownedGarments: ['initial-dress'], equippedGarmentId: 'initial-dress',
      pendingInteractionId: null, inventory: { candy: 0, herbal_tea: 0 }, explorationCursor: 0,
      chains: { windmill: { status: 'available', submitted: [] }, exchange: { status: 'available', submitted: [] } },
      policy: null, policyChosen: false, monthPlan: null, skippedSchool: false,
    }
    return {
      run, history,
      garments: [{ runId: command.runId, garmentId: 'initial-dress', design: garmentPresets[0]!.design, source: {kind:'preset',templateId:'initial-dress'} }],
      asset: avatar ? { runId: command.runId, assetId: avatarAssetId, blob: avatar } : undefined,
    }
  }, requireEmptyRuns)
}
export async function updateProfile(command: Command, input: unknown, avatar?: Blob) {
  const edit = profileEditSchema.parse(input)
  avatar = avatar ? await prepareAvatar(avatar) : undefined
  const avatarAssetId = avatar ? crypto.randomUUID() : undefined
  return commit(command, current => {
    if (!current) throw new Error('找不到当前进度')
    if (current.pendingInteractionId) throw new AppError('INTERACTION_PENDING', '请先结算或放弃未结算互动，再修改人物资料。模型设置仍可调整。')
    return {
      run: { ...current, profile: { ...current.profile, ...edit, avatarAssetId: avatarAssetId ?? current.profile.avatarAssetId } },
      asset: avatar && avatarAssetId ? { runId: command.runId, assetId: avatarAssetId, blob: avatar } : undefined,
    }
  })
}

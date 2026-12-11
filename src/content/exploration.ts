import type { CompleteMessage, ExplorationChoice, SettlementPreview } from '../domain/interaction'
import type { RunState } from '../domain/state'

export const explorationActivity = { title: '河岸探索', locationId: 'riverbank', playerRole: 'daughter', description: '沿郊外米莉斯河岸走一段，选择如何回应眼前的小事。每次预占 2 行动点。' } as const
type Line = [CompleteMessage['speakerId'], string]
type Choice = { id: ExplorationChoice; label: string; gains: { perception?: number; mood?: number; goodness?: number; stress?: number }; lines: Line[] }
const leave: Choice = { id: 'leave', label: '直接结束 · 无数值收益', gains: {}, lines: [
  ['daughter', '今天就走到这里吧。'], ['narrator', '你沿着来时的河岸步道慢慢返回，这段散步到此结束。'],
] }
export const encounters: { title: string; opening: Line[]; choices: Choice[] }[] = [
  { title: '河岸植物', opening: [
    ['narrator', '走过低矮的河堤，路边一小片草叶在风里翻出浅色的背面。水线附近的叶子圆一些，坡上的叶子则细长。'],
    ['daughter', '挨得这么近，长的样子却不一样。'],
    ['narrator', '你停在干燥的步道上，既可以凑近分辨叶片，也可以找个平稳的地方坐坐。'],
    ['daughter', '咦，这边的叶子怎么长得和那边的不同？'],
  ], choices: [
    { id: 'observe_plants', label: '仔细观察 · 感知 +1', gains: { perception: 1 }, lines: [['daughter', '这片叶子的边缘有细齿，那边的更圆。'], ['narrator', '你沿着叶脉和茎节逐一比较，把几种相近的叶形记在心里，随后继续往前走。']] },
    { id: 'enjoy_view', label: '坐下赏景 · 心情 +5', gains: { mood: 5 }, lines: [['daughter', '风吹过来的时候，水面像一整片在发亮。'], ['narrator', '你在干燥的石边坐下，听水声盖过远处的脚步。什么也不用赶着完成，心情渐渐舒展开来。']] }, leave,
  ] },
  { title: '被风吹散的路人纸页', opening: [
    ['narrator', '一阵风沿步道卷过，前方路人怀里的几页纸滑了出来。纸页在地上翻滚，散落在近旁的草边。'],
    ['daughter', '呀，你的纸被风吹走了！'],
    ['narrator', '路人一边压住剩下的纸，一边弯腰追赶脚边的一张。散落的几页都在岸边步道旁。'],
    ['daughter', '吹得到处都是……我要不要去帮忙捡呀？'],
  ], choices: [
    { id: 'collect_pages', label: '帮忙拾回 · 善恶 +1、压力 +2', gains: { goodness: 1, stress: 2 }, lines: [['narrator', '你快走几步压住纸角，把散页一一拾回交还。路人道了谢；追着风跑这一阵让你有些紧张，好在纸都找齐了。']] },
    { id: 'walk_around', label: '礼貌绕行 · 无数值变化', gains: {}, lines: [['narrator', '你向步道另一侧让出空位，绕开散落的纸页往前走去。身后的路人继续收拢那些纸张。']] }, leave,
  ] },
  { title: '岸边水洼中的小鱼', opening: [
    ['narrator', '河水退过一截，近岸留下一个浅浅的水洼。一条小鱼在里面转动，水洼与河流之间隔着一条松软的泥脊。'],
    ['daughter', '它游了一圈，还是回到同一个地方。'],
    ['narrator', '你停在稳固的岸边。脚旁有一段枯枝，正好能拨开近处的软泥引水。'],
    ['daughter', '水洼这么浅，小鱼被困在里面啦。'],
  ], choices: [
    { id: 'rescue_fish', label: '引水送回河中 · 善恶 +1、压力 +2', gains: { goodness: 1, stress: 2 }, lines: [['narrator', '你用枯枝一点点拨开松泥，让浅水连成细道。小鱼停了一会儿，终于顺着水游回河中；你一直绷着的肩膀才放下来。']] },
    { id: 'observe_fish', label: '静静观察 · 感知 +1', gains: { perception: 1 }, lines: [['narrator', '你蹲在岸边看它几次摆尾转身，留意着鱼鳍拨动水纹的节奏，随后沿步道慢慢返回。']] }, leave,
  ] },
]
export function explorationMessages(lines: Line[], run: RunState): CompleteMessage[] {
  return lines.map(([speakerId, text]) => ({ id: crypto.randomUUID(), role: speakerId === 'daughter' ? 'user' : 'assistant', speakerId, speakerName: speakerId === 'daughter' ? run.profile.daughterName : '旁白', text, createdAt: Date.now() }))
}
export function explorationResult(run: RunState, cursor: number, choice: ExplorationChoice): Extract<SettlementPreview['change'], { target: 'exploration' }> {
  const gains = encounters[cursor]!.choices.find(c => c.id === choice)!.gains
  const change = (before: number, delta: number, max: number) => ({ before, after: Math.min(max, before + delta), delta: Math.min(max - before, delta) })
  return { target: 'exploration', cursorBefore: cursor, cursorAfter: (cursor + 1) % 3,
    perception: change(run.daughter.abilities.perception, gains.perception ?? 0, 1000), mood: change(run.daughter.mood, gains.mood ?? 0, 100),
    goodness: change(run.daughter.goodness, gains.goodness ?? 0, 100), stress: change(run.daughter.stress, gains.stress ?? 0, 100) }
}

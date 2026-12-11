export const jobs = {
  porter: { name: '搬运工', income: 2000 }, weaver: { name: '织工', income: 2000 },
  hourly_worker: { name: '钟点工', income: 2000 }, sentry: { name: '哨兵', income: 2000 },
  fisher: { name: '渔民', income: 4000 }, vendor: { name: '小商贩', income: 4000 }, writer: { name: '作家', income: 4000 },
  musician: { name: '演奏家', income: 6000 }, painter: { name: '画家', income: 6000 }, researcher: { name: '研究员', income: 6000 },
} as const

export const abilities = { physique: '体魄', intellect: '智力', perception: '感知', charm: '魅力' } as const
export const dispositions = { goodness: '善恶', rebelliousness: '叛逆' } as const
export const specialties = {
  sword: '剑术', archery: '弓术', unarmed: '体术', willpower: '意志',
  mathematics: '数学', magic: '魔法', science: '科学', law: '法律',
  literature: '文学', music: '音乐', painting: '绘画', sculpture: '雕塑',
  faith: '信仰', social: '社交', housework: '家务', beauty: '美容',
} as const
export const npcNames = { jocelyn: '乔斯琳·卡特', hudson: '哈德森·坎贝尔', berenice: '贝雷妮丝·勒费弗尔' } as const
export const initialPersonality = '纯真、好奇、活泼开朗、没有小心思但有点自私。'
export const adoption = '5 岁时，家长在追逐疑似传说中的圣鸟踪迹时，于河岸花丛中发现了失忆的她，并收养了她。女儿与圣鸟的关系、失忆原因仍未确定。'
export const initialSavings = 2000
export const livingCost = 1000
export const monthlyActionPoints = 6
export const pressureFactor = (stress: number) => stress < 70 ? 1 : stress < 90 ? 0.8 : 0.6

const grades = {
  ability: [[19, '薄弱'], [49, '基础'], [99, '稳健'], [199, '出色'], [499, '卓越'], [1000, '非凡']],
  specialty: [[0, '未入门'], [29, '初学'], [99, '入门'], [199, '熟练'], [499, '精通'], [1000, '大师']],
  stress: [[39, '轻松'], [69, '有压力'], [89, '高压'], [100, '极高压']],
  mood: [[19, '低落'], [49, '不快'], [79, '平静'], [100, '愉快']],
  goodness: [[-40, '冷酷'], [-1, '自利'], [0, '中性'], [39, '友善'], [100, '仁厚']],
  rebelliousness: [[19, '低'], [59, '中'], [100, '高']],
} as const

export function grade(kind: keyof typeof grades, value: number) {
  const row = grades[kind].find(([max]) => value <= max)
  if (!row) throw new Error('数值超出展示范围')
  return row[1]
}
export function relationshipGrade(value: number, parent = false) {
  const index = value < 20 ? 0 : value < 40 ? 1 : value <= 60 ? 2 : 3
  return (parent ? ['疏远', '拘谨', '亲近', '亲密'] : ['认识', '熟络', '好友', '挚友'])[index]!
}

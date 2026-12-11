import type { abilities, specialties } from './rules'

export const policies = {
  independent: { name: '独立自律', description: '每门课程主能力额外 +1，副能力不变。' },
  considerate: { name: '善良体贴', description: '实际获得的亲子感情与同学好感增长提高 20%，四舍五入。' },
  curious: { name: '好奇求知', description: '本月首次学习每个科目，专业额外 +5；下月重新计算。' },
} as const
export type PolicyId = keyof typeof policies
export type CourseId = keyof typeof specialties
export type SlotId = CourseId | 'rest'
type Course = { group: string; main: keyof typeof abilities; secondary: keyof typeof abilities; text: string }
export const courses = {
  sword: { group: '武术', main: 'physique', secondary: 'perception', text: '她握紧练习用的木剑，从站姿、步法练到平稳挥剑。木剑一次次停在标记前，她开始分清出力与收势的时机。' },
  archery: { group: '武术', main: 'perception', secondary: 'physique', text: '弓弦拉开时，她留心肩膀的位置，把呼吸放慢再瞄向靶心。每次放箭后，她都回想箭落向哪边，再调整下一次的姿势。' },
  unarmed: { group: '武术', main: 'physique', secondary: 'perception', text: '体术课从重心移动练起，她试着在迈步时保持平衡。练习结束前，她又把防护和收势连着做了一遍，动作比开始时连贯了。' },
  willpower: { group: '武术', main: 'physique', secondary: 'perception', text: '这堂课要求她在重复训练中保持专注，察觉身体疲劳后调整节奏。她将长练习拆成一小段一小段，坚持完成，再记下自己容易分心的地方。' },
  mathematics: { group: '理学', main: 'intellect', secondary: 'perception', text: '她把题目中的数量逐项写下来，尝试用同一条规律解开不同的算式。检查答案时，一个漏掉的条件让她停下来，重新理清了推导。' },
  magic: { group: '理学', main: 'perception', secondary: 'intellect', text: '她观察基础术式的变化，按顺序反复练习控制。细微的差别需要仔细辨认，她把每次练习的步骤记在纸上，对照着找出不稳定的环节。' },
  science: { group: '理学', main: 'intellect', secondary: 'perception', text: '她先写下猜想，再逐项记录课堂演示中真正看到的现象。整理记录时，她把观察与猜测分开，尝试解释两次结果为何不同。' },
  law: { group: '理学', main: 'intellect', secondary: 'charm', text: '她读完课堂案例，先辨清各方提出的要求，再寻找适用的规则。轮到说明理由时，她练习把结论和依据按顺序讲清楚。' },
  literature: { group: '艺术', main: 'intellect', secondary: 'charm', text: '她读了一段短文，试着从用词和叙述顺序理解人物。随后，她换了几个句子再朗读，听出同一件事也能有不同的表达。' },
  music: { group: '艺术', main: 'perception', secondary: 'charm', text: '她先跟着节拍练习短小的乐句，再仔细听音与音之间的停顿。反复练过之后，她试着让一句旋律有清楚的起落，而不只是把音奏完。' },
  painting: { group: '艺术', main: 'perception', secondary: 'physique', text: '她观察静物的外轮廓和明暗，把看到的形状拆成几条简单的线。调整握笔力度之后，她又画了一遍，比较两张纸上的比例。' },
  sculpture: { group: '艺术', main: 'perception', secondary: 'physique', text: '她转动手里的泥坯，从不同方向检查体块的大小。指尖一点点修整表面时，她发现正面看似合适的部分，从侧面看还需要调整。' },
  faith: { group: '礼仪', main: 'perception', secondary: 'charm', text: '她安静听完课堂讲述，想了想其中谈到的信念与日常选择。分享感受时，她尝试认真倾听不同理解，再说明自己仍然困惑的地方。' },
  social: { group: '礼仪', main: 'charm', secondary: 'perception', text: '她练习问候、介绍和轮流发言，留意对方是否已经说完。一次表达不够清楚时，她换了种说法，也学着先问一句再作判断。' },
  housework: { group: '礼仪', main: 'physique', secondary: 'intellect', text: '她把清洁和整理的步骤排好顺序，先处理容易弄脏的地方。收尾时，她重新检查用具与桌面，记住哪些安排能少走几趟。' },
  beauty: { group: '礼仪', main: 'charm', secondary: 'perception', text: '她学习基础的清洁护理，观察颜色搭配带来的不同感觉。练习时，她放慢手上的动作，检查细节是否整齐，也记下适合自己的做法。' },
} as const satisfies Record<CourseId, Course>

export function pressureFeedback(stress: number) {
  if (stress >= 90) return '极高的压力让她很难一直集中精神。这堂课仍有收获，但需要更长时间消化，成长按 60% 计算。'
  if (stress >= 70) return '压力让她时不时走神，重新集中注意后才继续练习。本堂成长按 80% 计算。'
  if (stress >= 40) return '她带着一些压力完成了练习，偶尔停下来缓一口气。本堂成长没有折减。'
  return '她的状态比较轻松，能把注意力放在眼前的练习上。本堂成长没有折减。'
}

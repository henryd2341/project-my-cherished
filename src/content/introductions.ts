import type { HistoryRecord } from '../domain/state'

// WORLD.md 的已写初识经过；不扩写成未提供的逐句对话。
export function introductions(runId: string, daughter: string): HistoryRecord[] {
  return [
    { participant: 'jocelyn', title: '与乔斯琳初识', text: `在初级学院入学典礼上，乔斯琳坐在${daughter}旁边；典礼过后，她独自在长椅上啃面包时，${daughter}主动靠近了她，二人虽然在交流上有些障碍，但成功交换了各自的名字。` },
    { participant: 'hudson', title: '与哈德森初识', text: `入学典礼之前，${daughter}在走廊上碰到了哈德森，当时他向${daughter}询问大堂的位置，之后向${daughter}道谢并介绍了自己。` },
    { participant: 'berenice', title: '与贝雷妮丝初识', text: `入学典礼当天，贝雷妮丝在校门口自家的豪华马车旁告别父母，因周围同龄人碍于她的家世排场大多不敢轻易搭话，${daughter}却毫无负担地主动上前与她打招呼，两人由此相识。` },
  ].map(row => ({ runId, recordId: crypto.randomUUID(), monthIndex: 0, participantIds: ['daughter', row.participant], kind: 'origin', title: row.title, text: row.text }))
}

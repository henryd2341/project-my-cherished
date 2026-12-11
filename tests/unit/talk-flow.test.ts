import { expect, it } from 'vitest'
import { talkRows, type TalkMessage } from '../../src/ui/talk-flow'

const partner = { id:'jocelyn', name:'乔斯琳·卡特' } as const
const text = (id:string, value:string, speakerId:TalkMessage['speakerId']='narrator'):TalkMessage => ({id,speakerId,speakerName:id,text:value})
it('相邻叙述只用一个框；固定台词和玩家多行发言保留原说话人', () => {
  const fixed = [text('a','她翻开书。'),text('b','书里夹着一片叶子。'),text('梅芙','给我看看？','daughter')]
  expect(talkRows(fixed,[partner],false).map(r=>[r.speaker,r.lines])).toEqual([['narrator',['她翻开书。','书里夹着一片叶子。']],['daughter',['给我看看？']]])
  expect(talkRows([text('林','我听着。\n接着说。','parent')],[partner],true)).toHaveLength(1)
})
it('只识别当前对方署名的台词；动作、无署名的旧回复和其他人名只作旁白，原文和工具轨迹不丢', () => {
  const source='垫圈落地。\n她抬起头。\n乔斯琳：你听见了吗？\n旁白：风停了。\n哈德森：不在场。'
  const trace = {requests:1,calls:[]}
  const m={...text('a',source),toolTrace:trace}
  const rows=talkRows([m],[partner],true)
  expect(rows.map(r=>[r.speaker,r.lines])).toEqual([['narrator',['垫圈落地。','她抬起头。']],['jocelyn',['你听见了吗？']],['narrator',['风停了。','哈德森：不在场。']]])
  expect(rows.flatMap(r=>r.traces)).toEqual([trace]);expect(m.text).toBe(source)
  expect(talkRows([text('a','新名字：我在听。')],[{id:'daughter',name:'新名字'}],true)[0]?.speaker).toBe('daughter')
})

it('多人节点只识别在场角色，工作与独自探索不替路人分配头像', () => {
  const m = text('m','哈德森：我来搬。\n贝雷妮丝·勒费弗尔：明天见。\n乔斯琳：不在场。')
  const present = [{id:'hudson',name:'哈德森·坎贝尔'}, {id:'berenice',name:'贝雷妮丝·勒费弗尔'}] as const
  expect(talkRows([m],present,true).map(r=>r.speaker)).toEqual(['hudson','berenice','narrator'])
  expect(talkRows([m],[],true).map(r=>r.speaker)).toEqual(['narrator'])
})

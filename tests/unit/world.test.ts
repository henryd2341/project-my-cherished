import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { extractWorld } from '../../scripts/world'
import { compileWorldTemplate } from '../../src/ai/worldTemplate'
import { selectWorld } from '../../src/ai/worldActivation'

const source=readFileSync(new URL('../../src/content/WORLD.md',import.meta.url),'utf8')
it('实际17个作者块和6个常驻块完整抽取，保留正文/外标签但不发属性和注释',()=>{
  const {blocks}=extractWorld(source)
  expect(blocks).toHaveLength(17);expect(blocks.filter(b=>b.constant).map(b=>b.id)).toEqual(['world_setting','stage_setting','pyronel_region_overview','character_setting','character_parent','character_daughter'])
  for(const block of blocks){expect(block.template.startsWith(`<${block.id}>`)).toBe(true);expect(block.template.endsWith(`</${block.id}>`)).toBe(true);expect(block.template).not.toContain('priority=');expect(()=>compileWorldTemplate(block.template)).not.toThrow()}
})
it.each(['<x constant>body</x>','<x constant priority=1></y>','<x constant priority=1><y></y></x>','<x priority=1>body</x>','<x constant priority=1 adhere=-1></x>','<x constant priority=1 cooldown=1.5></x>','<x constant priority=1 adhere></x>','<x constant priorty=1></x>','<x constant priority=1 bogus=2></x>','<x constant priority=1></x><x constant priority=2></x>'])('非法作者块失败：%s',source=>{expect(()=>extractWorld(source)).toThrow()})
it('引号和裸整数属性、关键词空白、常驻期限警告',()=>{
  const {blocks,warnings}=extractWorld('<x constant priority="1" adhere=2 cooldown=3>正文</x><y priority=1 keywords="a  b" adhere="1" cooldown=2>Y</y>')
  expect(blocks[1]).toMatchObject({keywords:['a','b'],adhere:1,cooldown:2,sourceOrder:1});expect(warnings).toHaveLength(1)
})
it.each(['{{ daughter.rebelliiousness.value }}','{% if parent.missing %}bad{% endif %}','{% for x in daughter.abilities %}{{ x[1].bad }}{% endfor %}','{% include "secret" %}','{{ parent.name | raw }}','{{ parent.constructor }}','{% assign x = 1 %}','{% for x in daughter.abilities %}{{ x[1].id }}'])('不支持语法/缺字段/原型/未闭合静态拒绝：%s',source=>{expect(()=>compileWorldTemplate(source)).toThrow()})
it.each([
  [1,0,[true,false,false,false],[true,true,false,false]],
  [0,1,[true,true,true,true],[true,false,true,false]],
  [1,2,[true,true,true,true],[true,true,false,true]],
] as const)('adhere=%i cooldown=%i 按逻辑请求同时计时', (adhere,cooldown,hits,expected)=>{
  const {blocks}=extractWorld(`<x priority=1 keywords="hit" adhere=${adhere} cooldown=${cooldown}>x</x>`)
  let cursor={ordinal:0,blocks:{}}
  const included=hits.map(hit=>{const result=selectWorld(blocks,cursor,{currentUser:hit?'hit':'miss'});cursor=result.cursorAfter;return result.selectedBlockIds.length>0})
  expect(included).toEqual(expected)
})
it('逐条字面区分大小写，不跨消息拼词；先选后渲染无隐式召回',()=>{
  const {blocks}=extractWorld('<constant constant priority=10 adhere=2 cooldown=2>Jo</constant><x priority=1 keywords="Jo hello">x</x><y priority=1 keywords="he">y</y>')
  const result=selectWorld(blocks,{ordinal:0,blocks:{}},{previousAssistant:'hel',currentUser:'lo jo'})
  expect(result.selectedBlockIds).toEqual(['y','constant']);expect(result.cursorAfter.blocks).not.toHaveProperty('constant')
  expect(selectWorld(blocks,{ordinal:0,blocks:{}},{}).selectedBlockIds).toEqual(['constant'])
})
it('常驻四轮忽略期限；冷却不刷新，合法再次命中刷新两期限',()=>{
  const {blocks}=extractWorld('<c constant priority=2 adhere=99 cooldown=99>c</c><x priority=1 keywords="hit" adhere=3 cooldown=1>x</x>')
  let cursor={ordinal:0,blocks:{}}
  const rounds=Array.from({length:4},()=>{const result=selectWorld(blocks,cursor,{currentUser:'hit'});cursor=result.cursorAfter;return result})
  expect(rounds.map(row=>row.selectedBlockIds.includes('c'))).toEqual([true,true,true,true])
  expect(rounds.map(row=>row.cursorAfter.blocks.x)).toEqual([{adhereThrough:4,cooldownThrough:2},{adhereThrough:4,cooldownThrough:2},{adhereThrough:6,cooldownThrough:4},{adhereThrough:6,cooldownThrough:4}])
  expect(cursor.blocks).not.toHaveProperty('c')
})

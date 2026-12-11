import { expect, it } from 'vitest'
import source from '../../src/content/OPENING.md?raw'
import { openingStory } from '../../src/content/opening'

it.each(['father', 'mother'] as const)('19 幅插图按原文放映；姓名按字面显示：%s', parentRole => {
  const parentName = '唐{{daughter.name}}', daughterName = '小芙<em>'
  const story = openingStory({ parentRole, parentName, daughterName })
  const images = [...new Map(story.map(b => [b.shot, b.src])).entries()]
  expect(images.map(([shot]) => shot)).toEqual(Array.from({length:19}, (_, i) => i))
  for (const [i, src] of images) expect(src).toContain('/src/ui/assets/opening/' + String(i + 1).padStart(2, '0') + '-')
  const text = story.map(b => b.text).join('').replaceAll('\n', '')
  const expected = source.replace(/<!--[\s\S]*?-->/g, '').replace(/[\r\n]/g, '')
    .replace(/{% if parent.gender == '男' %}(.*?){% else %}(.*?){% endif %}/g, (_, m, f) => parentRole === 'father' ? m : f)
    .replace(/{{(daughter|parent).name}}/g, (_, who) => who === 'parent' ? parentName : daughterName)
  expect(text).toBe(expected)
  expect(story.find(b => b.shot === 8)?.text).toMatch(/^光辉历 1588年/)
  expect(story.find(b => b.shot === 12)?.src).toContain('13-hudson')
  expect(story.find(b => b.shot === 14)?.text).toContain('入学典礼在大堂内正式开始')
  expect(story.at(-1)?.src).toContain('19-first-day-report')
  expect(story.at(-1)?.text).toContain('正式拉开了帷幕')
})

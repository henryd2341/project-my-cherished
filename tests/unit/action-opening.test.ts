import { expect, it } from 'vitest'
import world from 'virtual:cherished-world'
import { selectWorld } from '../../src/ai/worldActivation'
import { actionOpening } from '../../src/content/actionOpening'
import { activities } from '../../src/content/activities'
import { emptyCursor } from '../../src/domain/context'
import type { ActivityId } from '../../src/domain/interaction'

const west = 'region_west_district', south = 'region_south_district'
const jocelyn = 'character_jocelyn_carter', hudson = 'character_hudson_campbell', berenice = 'character_berenice_lefebvre'
const expected: Record<ActivityId, string[]> = {
  talk_parent: [], talk_jocelyn: [west, jocelyn], talk_hudson: [west, hudson], talk_berenice: [west, berenice],
  work_market: [south], work_library: [west], work_sketch: [south], explore_river: ['region_outskirts'],
  event_a1: [west, jocelyn], event_a2: [west, jocelyn], event_a3: [west, jocelyn],
  event_b1: [west, south, hudson, berenice], event_b2: [south, hudson, berenice], event_b3: [west, hudson, berenice],
}
const profile = { daughterName: '露露', parentName: '安娜', parentRole: 'mother' } as const
it.each(Object.keys(expected) as ActivityId[])('%s：玩家只说“嗯”也能由开场命中在场人物与地点', id => {
  const opening = actionOpening(id, profile, activities[id].locationId)
  expect(opening).toContain('露露')
  if (id === 'talk_parent') expect(opening).toContain('母亲安娜')
  const hits = selectWorld(world, emptyCursor(), { previousAssistant: opening, currentUser: '嗯' }).trace.filter(b => b.reason === 'freshTrigger')
  expect(hits.map(b => b.id)).toEqual(expected[id])
})
it('小风车赴约采用前一节点定下的地点', () => {
  const opening = actionOpening('event_a3', profile, 'windmill_square')
  expect(opening).toContain('河畔风车广场')
  expect(opening).not.toContain('学院')
})

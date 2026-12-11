export const locations = {
  home: { name: '家', description: '在熟悉的窗边放松，也可以和女儿聊聊今天。' },
  academy: { name: '皇家学院', description: '课余的校园留着自习与运动的空间，也可以约见三位同学。' },
  market: { name: '米莉斯大集市', description: '沿河的露天摊位与带顶棚的百货区相接，日用品就在这里购买。' },
  windmill_square: { name: '河畔风车广场', description: '古老的改良魔导水力风车旁，人群往来。广场边的服装店挂着现货，也接连衣裙定制。' },
  riverbank: { name: '郊外米莉斯河岸', description: '沿米莉斯河走出城区，浅滩边的草叶与水声渐渐清晰。这里可以进行一次轻探索。' },
} as const
export type LocationId = keyof typeof locations
export const dailyActivities = {
  rest: { name: '自由休息', locationId: 'home', text: '把手边的事暂时放下，在家慢慢歇了一会儿。窗外的声响远了，呼吸也轻快起来。' },
  study: { name: '自习', locationId: 'academy', ability: 'intellect', text: '把不明白的地方重新读了一遍，在纸上梳理思路，终于弄清一个小问题。' },
  exercise: { name: '运动', locationId: 'academy', ability: 'physique', text: '在学院空地做完一轮基础练习，活动开手脚，再慢慢调整呼吸。' },
  observe: { name: '观察人群', locationId: 'windmill_square', ability: 'perception', text: '在广场边留意来往的人：步伐、停顿和说话时的小动作，原来都有各自的节奏。' },
} as const
export const items = {
  candy: { name: '糖果', price: 50, effect: '心情 +5', text: '拆开一颗糖果，甜味在嘴里慢慢化开。' },
  herbal_tea: { name: '花草茶', price: 100, effect: '压力 −10', text: '泡开一份花草茶，等热气稍散后慢慢喝完，给自己留了一小段安静时间。' },
} as const
export type ItemId = keyof typeof items

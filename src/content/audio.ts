export const music = {
  'theme-title.ogg': ['标题画面', '黒魔 · 神様の花畑-自宅'],
  'theme-opening-memory.ogg': ['开场回忆', '黒魔 · Hearts in Sync'],
  'location-home.ogg': ['家的主题', 'xyce · jet stream'],
  'location-academy.ogg': ['皇家学院', 'FearofDark · Surfing on a Sine Wave'],
  'location-market.ogg': ['米莉斯大集市', 'xyce · arbre de vie'],
  'location-windmill-square.ogg': ['河畔风车广场', 'xyce · arc en ciel'],
  'location-riverbank.ogg': ['郊外米莉斯河岸', 'FearofDark · These Broken Souls of Mine'],
  'mood-quiet-reflection.ogg': ['安静独思', '黒魔 · 想いでの金平糖'],
  'mood-lively-bustle.ogg': ['欢快喧闹', '黒魔 · 幻妖列車の旅'],
} as const
export const effects = {
  'ui-hover.ogg': ['按钮悬停'], 'ui-confirm.ogg': ['确认选择'], 'ui-cancel.ogg': ['返回与取消'],
  'ui-page-turn.wav': ['手帐翻页'], 'travel-footsteps.ogg': ['地点脚步'], 'action-complete.ogg': ['行动结算'],
} as const
export type Music = keyof typeof music
export type Effect = keyof typeof effects
export type Clip = Music | Effect
export const isMusic = (id: Clip): id is Music => id in music

import type { LocationId } from '../content/daily'
import type { npcNames } from '../content/rules'

export type Schoolmate = keyof typeof npcNames
export const background = (id: LocationId) => new URL(`./assets/backgrounds/${id}.webp`, import.meta.url).href
export const figure = (id: Schoolmate) => new URL(`./assets/figures/${id}.webp`, import.meta.url).href
export const portrait = (id: Schoolmate | 'daughter' | 'parent') => new URL(`./assets/portraits/${id}.webp`, import.meta.url).href
export const icon = (id: string) => new URL(`./assets/icons/${id}.png`, import.meta.url).href
export const courseArt = (group: '武术'|'理学'|'艺术'|'礼仪'|'rest'|'policy') => {
  const id = {武术:'martial',理学:'science',艺术:'arts',礼仪:'etiquette',rest:'rest',policy:'policy'}[group]
  return new URL(`./assets/course-art/${id}.webp`, import.meta.url).href
}

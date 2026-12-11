import { Liquid } from 'liquidjs'
import manuscript from './OPENING.md?raw'
import tulipBird from '../ui/assets/opening/01-tulip-bird.webp'
import pyronelStreet from '../ui/assets/opening/02-pyronel-street.webp'
import sky from '../ui/assets/opening/03-sky.webp'
import riverbank from '../ui/assets/opening/04-riverbank-pov.webp'
import driftingCradle from '../ui/assets/opening/05-drifting-cradle.webp'
import cradleInGrass from '../ui/assets/opening/06-cradle-in-grass.webp'
import ageFive from '../ui/assets/opening/07-daughter-age-five.webp'
import ageFiveSmile from '../ui/assets/opening/08-daughter-age-five-smile.webp'
import ageTen from '../ui/assets/opening/09-daughter-age-ten.webp'
import academyGate from '../ui/assets/opening/10-academy-gate.webp'
import berenice from '../ui/assets/opening/11-berenice.webp'
import maeveBerenice from '../ui/assets/opening/12-maeve-berenice.webp'
import hudson from '../ui/assets/opening/13-hudson.webp'
import maeveHudson from '../ui/assets/opening/14-maeve-hudson.webp'
import ceremonyHall from '../ui/assets/opening/15-ceremony-hall.webp'
import seatedMaeveJocelyn from '../ui/assets/opening/16-seated-maeve-jocelyn.webp'
import jocelynOnBench from '../ui/assets/opening/17-jocelyn-on-bench.webp'
import maeveJocelyn from '../ui/assets/opening/18-maeve-jocelyn.webp'
import firstDayReport from '../ui/assets/opening/19-first-day-report.webp'
import type { NewGame } from '../domain/state'

// The first words on each plate mark the cut; the manuscript owns all spoken text.
const plates = [
  ['派罗涅尔有一个', '衔花的圣鸟', tulipBird],
  ['光辉历1583', '派罗涅尔的街头', pyronelStreet],
  ['那一刻', '掠过天空的白影', sky],
  ['{{parent.name}}也是', '郊外的河岸', riverbank],
  ['“天色不早了', '漂来的摇篮', driftingCradle],
  ['摇篮漂到岸边', '草丛里的孩子', cradleInGrass],
  ['几天过去', '一个新的名字', ageFive],
  ['“‘{{daughter.name}}’……', '五岁女孩的笑容', ageFiveSmile],
  ['光辉历 1588', '十岁的女儿', ageTen],
  ['坐落在西街区', '皇家学院的校门', academyGate],
  ['和{{parent.name}}挥手', '马车旁的贝雷妮丝', berenice],
  ['待马车缓缓驶离', '与贝雷妮丝初识', maeveBerenice],
  ['告别贝雷妮丝后', '走廊里的哈德森', hudson],
  ['见到迎面走来的', '给哈德森指路', maeveHudson],
  ['不久之后', '入学典礼', ceremonyHall],
  ['{{daughter.name}}在座位区', '邻座的女孩', seatedMaeveJocelyn],
  ['{{daughter.name}}顺着庭院', '长椅上的乔斯琳', jocelynOnBench],
  ['想起刚才在典礼上', '与乔斯琳搭话', maeveJocelyn],
  ['告别乔斯琳后', '校门前的重逢', firstDayReport],
] as const
const paragraphs = manuscript.replace(/<!--[\s\S]*?-->/g, '').trim().split(/\r?\n\s*\r?\n/)
const cuts = plates.map(([start]) => paragraphs.findIndex(p => p.startsWith(start)))
const liquid = new Liquid()

function captions(paragraphs: string[]) {
  const pages: string[] = []
  let page = ''
  for (const paragraph of paragraphs) {
    const sentences = paragraph.split(/(?<=[。！？；][”’]?)(?![”’])/u)
    for (const [i, sentence] of sentences.entries()) {
      if (!sentence) continue
      if (page && (page.length + sentence.length > 78 || (i === 0 && page.includes('\n')))) {
        pages.push(page); page = ''
      }
      page += (page && i === 0 ? '\n' : '') + sentence
    }
  }
  if (page) pages.push(page)
  return pages
}

export function openingStory(profile: Pick<NewGame, 'parentName' | 'parentRole' | 'daughterName'>) {
  const family = { parent: { name: profile.parentName, gender: profile.parentRole === 'father' ? '男' : '女' }, daughter: { name: profile.daughterName } }
  return plates.flatMap(([, title, src], shot) => {
    const lines = paragraphs.slice(cuts[shot], cuts[shot + 1]).map(p => String(liquid.parseAndRenderSync(p, family)))
    return captions(lines).map(text => ({ shot, title, src, text }))
  })
}

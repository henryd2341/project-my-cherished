import { expect, test, type Page } from '@playwright/test'
import { closeGuide, visit } from '../fixtures/visit'

// Observe the real media clock and output graph, without replacing playback or decoding.
declare global { interface Window { audioFacts(): {
  music: { file:string; pos:number; volume:number; fade:number; signal:boolean }[]; effects:number[]; fadeAtStart:number[]
} } }
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const links = new WeakMap<AudioNode, GainNode>(), meters = new WeakMap<AudioNode, AnalyserNode>()
    const decks: MediaElementAudioSourceNode[] = [], effects:number[] = [], fadeAtStart:number[] = []
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, { apply(fn, node, args) {
      if (args[0] instanceof GainNode) links.set(node, args[0])
      if (node instanceof GainNode && args[0] === node.context.destination) {
        const meter = node.context.createAnalyser(); meters.set(node, meter); Reflect.apply(fn, node, [meter])
      }
      return Reflect.apply(fn, node, args)
    } })
    AudioContext.prototype.createMediaElementSource = new Proxy(AudioContext.prototype.createMediaElementSource, {
      apply(fn, ctx, args) {
        const node = Reflect.apply(fn, ctx, args); decks.push(node)
        node.mediaElement.addEventListener('playing', () => fadeAtStart.push(links.get(node)!.gain.value))
        return node
      },
    })
    AudioBufferSourceNode.prototype.start = new Proxy(AudioBufferSourceNode.prototype.start, {
      apply(fn, node, args) { effects.push(links.get(node)!.gain.value); return Reflect.apply(fn, node, args) },
    })
    window.audioFacts = () => ({ effects, fadeAtStart, music:decks.filter(n => !n.mediaElement.paused).map(n => {
      const gain = links.get(links.get(n)!)!, data = new Uint8Array(128)
      meters.get(gain)!.getByteTimeDomainData(data)
      return { file:new URL(n.mediaElement.src).pathname.split('/').pop()!, pos:n.mediaElement.currentTime,
        volume:Number(gain.gain.value.toFixed(4)), fade:links.get(n)!.gain.value, signal:data.some(sample => sample !== 128) }
    }) })
  })
})
const reading = (page:Page) => page.evaluate(() => window.audioFacts())
const current = async (page:Page, file:string) => {
  await expect.poll(async () => (await reading(page)).music.filter(m => m.pos > 0).map(m => m.file)).toEqual([file])
}
const slider = (page:Page, name:string) => page.getByRole('slider', { name, exact:true })
const button = (page:Page, name:string) => page.getByRole('button', { name, exact:true })
async function mix(page:Page) {
  await button(page,'设置').click(); await page.getByRole('tab', {name:'系统设置'}).click()
}

test.describe('允许有声自动播放', () => {
  const allowed = test.extend({launchOptions:{args:['--autoplay-policy=no-user-gesture-required']}})
  allowed('慢加载后无需交互，从静音淡入标题曲', async ({page}) => {
    await page.route('**/bgm/theme-title.ogg', async route => {
      await new Promise(resolve => setTimeout(resolve, 1500)) // Longer than the entire fade.
      await route.continue()
    })
    await page.goto('/')
    await current(page,'theme-title.ogg')
    expect((await reading(page)).fadeAtStart).toEqual([0])
    await expect.poll(async () => {
      const fade = (await reading(page)).music[0]?.fade ?? 0
      return fade > .05 && fade < .95
    }).toBe(true)
    await expect.poll(async () => (await reading(page)).music[0]?.fade).toBe(1)
    await expect.poll(async () => (await reading(page)).music[0]?.signal).toBe(true)
    expect((await reading(page)).effects).toEqual([])
  })
})

test.describe('浏览器要求首次交互', () => {
  const restricted = test.extend({launchOptions:{args:['--autoplay-policy=document-user-activation-required']}})
  restricted('自动播放受阻后，普通按键即可淡入，不需要触发音效', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = new Proxy(HTMLMediaElement.prototype.play, {
        apply(fn, el, args) {
          const playing: Promise<void> = Reflect.apply(fn, el, args)
          void playing.catch(err => console.debug('media play: ' + err.name))
          return playing
        },
      })
    })
    const blocked = page.waitForEvent('console', msg => msg.text() === 'media play: NotAllowedError')
    await page.goto('/'); await blocked
    await page.keyboard.press('a')
    await current(page,'theme-title.ogg')
    expect((await reading(page)).fadeAtStart).toEqual([0])
    await expect.poll(async () => (await reading(page)).music[0]?.signal).toBe(true)
    expect((await reading(page)).effects).toEqual([])
  })
})

test('标题与游戏共用混音台：实时增益、试听恢复、独立静音与刷新', async ({ page }, info) => {
  await page.goto('/')
  await mix(page)
  await expect(page.getByRole('slider')).toHaveCount(3)
  await current(page,'theme-title.ogg')
  await expect.poll(async () => (await reading(page)).music[0]?.signal).toBe(true)
  await page.screenshot({path:info.outputPath('volume-desk.png')})
  await page.getByRole('button',{name:/音乐音量/}).click()
  await expect(page.getByRole('slider')).toHaveCount(12)
  for (const [label, value] of Object.entries({
    主音量:75, 音乐音量:65, 音效音量:80, 标题画面音量:50, 开场回忆音量:35, 家的主题音量:75,
    皇家学院音量:45, 米莉斯大集市音量:45, 河畔风车广场音量:50, 郊外米莉斯河岸音量:100, 安静独思音量:50, 欢快喧闹音量:30,
  })) await expect(slider(page,label)).toHaveValue(String(value))
  for (const name of ['主音量','音乐音量','标题画面音量']) await slider(page,name).fill('50')
  await expect.poll(async () => (await reading(page)).music[0]?.volume).toBe(.125)
  await slider(page,'音乐音量').press('Home')
  await expect.poll(async () => (await reading(page)).music[0]?.volume).toBe(0)
  await slider(page,'音乐音量').fill('50')
  await button(page,'试听：郊外米莉斯河岸').click(); await current(page,'location-riverbank.ogg')
  await slider(page,'郊外米莉斯河岸音量').fill('40')
  await expect.poll(async () => (await reading(page)).music[0]?.volume).toBe(.1)
  await page.screenshot({path:info.outputPath('music-tracks.png')})
  await page.getByRole('tab',{name:'模型与连接设置'}).click(); await current(page,'theme-title.ogg')
  await page.getByRole('tab',{name:'系统设置'}).click()
  await page.getByRole('button',{name:/音效音量/}).click()
  await expect(page.getByRole('slider')).toHaveCount(9)
  for (const [label, value] of Object.entries({
    按钮悬停音量:40, 确认选择音量:50, 返回与取消音量:85, 手帐翻页音量:100, 地点脚步音量:100, 行动结算音量:95,
  })) await expect(slider(page,label)).toHaveValue(String(value))
  await slider(page,'音效音量').fill('40'); await slider(page,'地点脚步音量').fill('25')
  await button(page,'试听：地点脚步').click()
  await expect.poll(async () => (await reading(page)).effects.at(-1)).toBeCloseTo(.05)
  await expect.poll(async () => (await reading(page)).music[0]?.volume).toBe(.125)
  await slider(page,'主音量').press('Home')
  await expect.poll(async () => (await reading(page)).music[0]?.volume).toBe(0)
  await page.setViewportSize({width:390,height:844})
  await button(page,'试听：行动结算').scrollIntoViewIfNeeded()
  await expect(button(page,'试听：行动结算')).toBeInViewport()
  expect(await page.getByRole('tabpanel').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({path:info.outputPath('sfx-portrait.png')})
  await page.setViewportSize({width:1280,height:720})
  await page.reload(); await mix(page); await expect(slider(page,'主音量')).toHaveValue('0')
  await page.keyboard.press('Escape'); await button(page,'开始新游戏').click()
  await page.getByLabel('家长姓名',{exact:true}).fill('林')
  await button(page,'创建家庭，进入第一月').click(); await button(page,'跳过序章').click()
  await closeGuide(page)
  await mix(page); await page.getByRole('button',{name:/音乐音量/}).click()
  await expect(slider(page,'主音量')).toHaveValue('0')
  await expect(slider(page,'郊外米莉斯河岸音量')).toHaveValue('40')
})

test('序章、地点、剧情与结算使用对应的真实文件', async ({page}) => {
  const fetched = new Set<string>()
  page.on('response', r => { if (r.ok() && r.url().includes('/sfx/') && r.headers()['content-type']?.startsWith('audio/')) fetched.add(new URL(r.url()).pathname.split('/').pop()!) })
  await page.goto('/'); await button(page,'开始新游戏').click()
  await current(page,'location-home.ogg')
  await button(page,'返回主界面').click(); await current(page,'theme-title.ogg')
  await button(page,'开始新游戏').click()
  await page.getByLabel('家长姓名',{exact:true}).fill('林'); await button(page,'创建家庭，进入第一月').click()
  await current(page,'theme-opening-memory.ogg')
  const pos = (await reading(page)).music[0]!.pos
  await button(page,'下一段').click()
  expect((await reading(page)).music[0]!.pos).toBeGreaterThanOrEqual(pos)
  await button(page,'跳过序章').click(); await current(page,'location-home.ogg')
  await closeGuide(page)
  await button(page,'本月安排').click(); await page.getByLabel('教育方针').selectOption('considerate')
  await button(page,'确认本月方针').click(); await button(page,'本月逃课').click()
  await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible(); await page.keyboard.press('Escape')
  for (const [place,file] of [['郊外米莉斯河岸','location-riverbank.ogg'], ['米莉斯大集市','location-market.ogg'],
    ['河畔风车广场','location-windmill-square.ogg'], ['皇家学院','location-academy.ogg']] as const) {
    await visit(page,place); await current(page,file)
  }
  await button(page,'查看事件 · 风车下的旧书摊').click(); await current(page,'mood-lively-bustle.ogg')
  await page.keyboard.press('Escape'); await current(page,'location-academy.ogg')
  expect(fetched.has('action-complete.ogg')).toBe(false)
  await button(page,'自习 · 1 行动点').click()
  await expect(page.getByRole('status')).toContainText('行动点')
  await expect.poll(() => [...fetched].sort()).toEqual(['action-complete.ogg','travel-footsteps.ogg','ui-cancel.ogg','ui-confirm.ogg','ui-hover.ogg','ui-page-turn.wav'])
})

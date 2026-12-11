import { expect, test, type Page } from '@playwright/test'
import { closeGuide, openNewGame } from '../fixtures/visit'

async function register(page: Page) {
  await openNewGame(page)
  await page.getByLabel('家长姓名', { exact: true }).fill('林')
  await page.getByLabel('女儿姓名', { exact: true }).fill('春芽')
  await page.getByRole('radio', { name: '母亲' }).check()
  await page.getByRole('button', { name: '创建家庭，进入第一月' }).click()
  await expect(page.getByRole('img', { name: '衔花的圣鸟' })).toBeVisible()
}

test('从圣鸟到校门重逢：自动换段、暂停、翻页及自然结束', async ({page}, info) => {
  const images = new Set<string>()
  page.on('request', r => { if (r.resourceType() === 'image' && r.url().includes('/opening/')) images.add(r.url()) })
  await page.clock.install()
  await register(page)
  await expect(page.getByRole('region', {name:'家主场景'})).toHaveCount(0)
  const art = page.locator('.opening-plate img'), text = page.locator('.opening-caption')
  await expect.poll(() => art.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1672)
  await page.getByRole('button', {name:'暂停播放'}).click()
  const first = await text.innerText()
  await page.clock.fastForward(30_000)
  await expect(text).toHaveText(first)
  expect(images.size).toBeLessThanOrEqual(2)
  await page.screenshot({path:info.outputPath('opening-memory.png'), animations:'disabled'})
  await page.getByRole('button', {name:'继续播放'}).click()
  await page.clock.fastForward(30_000)
  await expect(text).not.toHaveText(first)
  await page.getByRole('button', {name:'暂停播放'}).click()
  await page.getByRole('button', {name:'下一段'}).click()
  await page.getByRole('button', {name:'继续播放'}).click()

  const seen = new Set(['01 / 19'])
  const next = page.getByRole('button', {name:'下一段',exact:true})
  for (let i = 0; i < 100; i++) {
    const plate = await page.getByLabel('插图进度').innerText()
    if (!seen.has(plate)) {
      seen.add(plate)
      // Playback schedules its next caption only after the full plate loads.
      await art.evaluate((image:HTMLImageElement) => image.decode())
      await expect.poll(() => art.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1672)
      if (plate === '09 / 19') await page.screenshot({path:info.outputPath('opening-academy.png'), animations:'disabled'})
      if (plate === '14 / 19') {
        await page.setViewportSize({width:844,height:390})
        await expect(next).toBeInViewport({ratio:1})
        await page.screenshot({path:info.outputPath('opening-landscape.png'), animations:'disabled'})
      }
    }
    if (!await next.count()) break
    await page.clock.fastForward(30_000)
  }
  expect(seen.size).toBe(19)
  await expect(text).toContainText('正式拉开了帷幕')
  await page.clock.fastForward(30_000)
  await closeGuide(page)
  await expect(page.getByRole('region', {name:'家主场景'})).toBeFocused()
  await expect(page.getByRole('heading', {name:'春芽的九月'})).toBeVisible()
})

test('插图加载失败仍能读文字，转为竖屏也能跳过', async ({page}, info) => {
  await page.route('**/01-tulip-bird.webp', route => route.abort())
  await openNewGame(page)
  await page.getByLabel('家长姓名', {exact:true}).fill('林')
  await page.getByRole('button', {name:'创建家庭，进入第一月'}).click()
  await expect(page.getByText('插图未能载入 · 衔花的圣鸟')).toBeVisible()
  await expect(page.locator('.opening-caption')).toContainText('派罗涅尔有一个古老的传说')
  await page.setViewportSize({width:390,height:844})
  const skip = page.getByRole('button', {name:'跳过序章'})
  await expect(skip).toBeInViewport({ratio:1})
  await page.getByRole('button', {name:'下一段'}).click()
  await page.getByRole('button', {name:'下一段'}).click()
  await expect.poll(() => page.locator('.opening-plate img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1672)
  await page.screenshot({path:info.outputPath('opening-portrait.png'), animations:'disabled'})
  await skip.click()
  await expect(page.getByRole('region', {name:'家主场景'})).toBeFocused()
  await page.setViewportSize({width:844,height:390})
  await expect(page.getByRole('dialog', {name:'玩法指南'})).toBeVisible()
})

test('播到一半刷新不重播，也不创建第二个家庭', async ({page}) => {
  await register(page)
  await page.reload()
  await closeGuide(page)
  await expect(page.getByRole('heading', {name:'春芽的九月'})).toBeVisible()
  await expect(page.getByTestId('money')).toHaveText('金币 3000')
  await page.getByRole('button', {name:'存档与备份'}).click()
  await expect(page.getByRole('navigation', {name:'要查看的进度'}).locator('button[aria-pressed]')).toHaveCount(1)
})

test('序章文件下载失败时仍可进入刚保存的家庭', async ({page}) => {
  await page.route('**/OpeningFilm.vue', route => route.abort())
  await openNewGame(page)
  await page.getByLabel('家长姓名', {exact:true}).fill('林')
  await page.getByRole('button', {name:'创建家庭，进入第一月'}).click()
  await expect(page.getByRole('status')).toHaveText('序章未能载入，家庭进度已保存。')
  await page.getByRole('button', {name:'直接进入第一月'}).click()
  await closeGuide(page)
  await expect(page.getByRole('region', {name:'家主场景'})).toBeFocused()
})

import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 844, height: 390 }, launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

test('页面、输入框与弹窗共用滚动条；滚轮能独立滚动弹窗正文', async ({ page }, info) => {
  await openNewGame(page)
  await page.locator('.register-extras summary').press('Enter')
  const appearance = page.getByLabel('家长外貌')
  await appearance.fill('浅色短发。\n'.repeat(20))
  await appearance.press('Control+Home')
  await appearance.press('Control+End')
  expect(await appearance.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const parts = (el: Element) => [
    getComputedStyle(el).scrollbarWidth, getComputedStyle(el).scrollbarColor,
    getComputedStyle(el, '::-webkit-scrollbar').width, getComputedStyle(el, '::-webkit-scrollbar').height,
    getComputedStyle(el, '::-webkit-scrollbar-thumb').backgroundColor,
    getComputedStyle(el, '::-webkit-scrollbar-track').backgroundColor,
  ]
  await page.mouse.move(-10,-10) // Read the idle thumb, not its hover colour.
  const theme = await page.locator('html').evaluate(parts)
  expect(theme).toEqual(['auto', 'auto', '12px', '12px', 'rgb(223, 189, 130)', 'rgb(43, 32, 52)'])
  expect(await page.locator('.creation').evaluate(parts)).toEqual(theme)
  expect(await appearance.evaluate(parts)).toEqual(theme)
  await page.getByLabel('家长姓名', { exact: true }).fill('林')
  await createAndEnterMonth(page)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('tab', { name: '模型与连接设置' }).click()
  const paper = page.getByRole('tabpanel', { name: '模型与连接设置' })
  expect(await paper.evaluate(parts)).toEqual(theme)
  await paper.hover()
  await page.mouse.wheel(0, 240)
  await expect.poll(() => paper.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await page.screenshot({ path: info.outputPath('scrollbar-landscape.png') })
})

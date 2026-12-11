import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { expect, test } from '@playwright/test'

test('未安装字体时，标题、正文和请求原文都用游戏自带的字形', async ({page}) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  await cdp.send('CSS.setLocalFontsEnabled', {enabled:false})
  await openNewGame(page)
  const rendered = async (selector:string) => {
    await expect(page.locator(selector)).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => true))
    const {root} = await cdp.send('DOM.getDocument')
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId, selector})
    const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId})
    return fonts.filter(f => f.isCustomFont && f.glyphCount > 0).map(f => f.familyName)
  }
  expect(await rendered('.creation h1')).toContain('CLFN 24x CN')
  expect(await rendered('.welcome .eyebrow')).toContain('Unifont')
  await page.getByLabel('家长姓名', {exact:true}).fill('林')
  await createAndEnterMonth(page)
  await page.getByRole('button', {name:'设置', exact:true}).click()
  await page.getByRole('tab', {name:'请求上下文检查'}).click()
  await page.getByRole('button', {name:'从已保存进度预览'}).click()
  await page.getByText('systemPrefix · 角色、工具、约束与任务数据', {exact:true}).click()
  expect(await rendered('.context-result details[open] pre')).toContain('Unifont')
})

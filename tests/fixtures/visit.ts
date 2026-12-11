import type { Page } from '@playwright/test'

export async function openNewGame(page: Page) {
  await page.goto('/')
  await page.getByRole('button', {name:'开始新游戏', exact:true}).click()
}

export async function createAndEnterMonth(page: Page) {
  const firstVisit = await page.evaluate(() => localStorage.getItem('cherished-guide-seen') !== 'true')
  await page.getByRole('button', {name:'创建家庭，进入第一月', exact:true}).click()
  await page.getByRole('button', {name:'跳过序章', exact:true}).click()
  if (firstVisit) await closeGuide(page)
}

export const closeGuide = (page: Page) => page.getByRole('dialog', {name:'玩法指南'}).getByRole('button', {name:'关闭', exact:true}).click()

export async function continueGame(page: Page) {
  await page.goto('/')
  await page.getByRole('button', {name:'继续游戏', exact:true}).click()
  await page.getByRole('button', {name:'继续这个进度', exact:true}).click()
}

export async function visit(page: Page, place: string) {
  await page.getByRole('button', {name: '地图', exact: true}).click()
  await page.getByRole('button', {name: place, exact: true}).click()
}

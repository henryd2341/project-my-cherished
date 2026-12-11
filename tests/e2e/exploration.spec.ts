import { continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
async function ready(page:Page){
  await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page)
  await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('considerate');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')
}
async function snapshot(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)})
  const names=['runs','history','commands','drafts','facts'],tx=db.transaction(names,'readonly'),rows=await Promise.all(names.map(name=>new Promise<any[]>(resolve=>{const r=tx.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)})));db.close();return {run:rows[0]![0],history:rows[1]!,commands:rows[2]!,drafts:rows[3]!,facts:rows[4]!}
})}
async function open(page:Page){await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'郊外米莉斯河岸',exact:true}).click();await page.getByRole('button',{name:'选择河岸探索',exact:true}).click();await page.getByRole('button',{name:'开始河岸探索 · 预占 2 点'}).click();await expect(page.getByRole('region',{name:'探索分支'})).toBeVisible()}
const preview=(page:Page)=>page.getByRole('button',{name:'结束探索，查看结算预览'}).click()
async function confirm(page:Page){await page.getByRole('button',{name:'确认结算 · 消耗 2 行动点'}).click();await expect(page.getByRole('status')).toContainText('探索已保存')}

test('真实三遭遇一周轮换、完整反馈与历史，AP耗尽及跨月后仍回植物',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await ready(page)
  const before=await snapshot(page);await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'郊外米莉斯河岸',exact:true}).click();await expect(page.getByRole('img',{name:'郊外米莉斯河岸场景'})).toBeVisible();await page.screenshot({path:info.outputPath('08-riverbank.png')});expect(await snapshot(page)).toEqual(before);await page.keyboard.press('Escape')
  for(const [title,option,cursor] of [['河岸植物','仔细观察 · 感知 +1',1],['被风吹散的路人纸页','帮忙拾回 · 善恶 +1、压力 +2',2],['岸边水洼中的小鱼','引水送回河中 · 善恶 +1、压力 +2',0]] as const){
    await open(page);await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
    if(title==='河岸植物'){
      await page.setViewportSize({width:844,height:390})
      await expect(page.getByRole('region',{name:'对话流'})).toBeInViewport()
      await page.screenshot({path:info.outputPath('river-story-landscape.png')})
    }
    await page.getByRole('button',{name:option,exact:true}).click();await expect(page.getByRole('region',{name:'探索分支'})).toHaveCount(0)
    await page.setViewportSize({width:1440,height:1500});await page.locator('.transcript').screenshot({path:info.outputPath(`08-encounter-${cursor}-transcript.png`)});await page.setViewportSize({width:1440,height:900});await preview(page);await expect(page.getByText('确认后进入下一个遭遇；放弃不推进轮换。',{exact:true})).toBeVisible();await confirm(page);expect((await snapshot(page)).run.explorationCursor).toBe(cursor);await page.keyboard.press('Escape')
  }
  const done=await snapshot(page);expect(done.run.actionPoints).toBe(0);expect(done.run.money).toBe(3000);expect(done.run.daughter.abilities.perception).toBe(21);expect(done.run.daughter.goodness).toBe(22);expect(done.run.daughter.stress).toBe(4);expect(done.facts).toHaveLength(3)
  await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'郊外米莉斯河岸',exact:true}).click();await expect(page.getByRole('button',{name:'选择河岸探索'})).toBeDisabled();await page.getByText('地点详情',{exact:true}).click();await expect(page.getByText('可用行动点不足，需要 2 点。')).toBeVisible();await page.keyboard.press('Escape')
  await page.reload();await page.getByRole('button',{name:'经历档案',exact:true}).click();await expect(page.getByText('确认后进入下一个遭遇；放弃不推进轮换。',{exact:true})).toHaveCount(0);await page.locator('article').filter({has:page.getByRole('heading',{name:'第 1 月 · 河岸探索 · 岸边水洼中的小鱼',exact:true})}).getByText('展开完整对话',{exact:true}).click();await expect(page.getByText('这里开一个小口，水就能接上了。',{exact:true})).toBeVisible();await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'结束本月',exact:true}).click();await page.getByRole('button',{name:'确认结束本月',exact:true}).click();await page.getByLabel('教育方针').selectOption('considerate');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape');await open(page);await expect(page.getByRole('heading',{name:'河岸植物',exact:true})).toBeVisible();expect(errors).toEqual([])
})
test('另三分支不累加：赏景夹紧、绕行零收益、观察鱼感知；每次仍2AP',async({page})=>{
  await ready(page)
  for(const [option,perception] of [['坐下赏景 · 心情 +5',20],['礼貌绕行 · 无数值变化',20],['静静观察 · 感知 +1',21]] as const){
    await open(page);await page.getByRole('button',{name:option,exact:true}).click();await preview(page);await confirm(page);const state=await snapshot(page);expect(state.run.daughter.mood).toBe(100);expect(state.run.daughter.goodness).toBe(20);expect(state.run.daughter.stress).toBe(0);expect(state.run.daughter.abilities.perception).toBe(perception);await page.keyboard.press('Escape')
  }
  expect((await snapshot(page)).run.actionPoints).toBe(0)
})
test('已选分支和预览刷新恢复、放弃不推进，直接结束零收益；保存失败整体回滚及陈旧页',async({page,context},info)=>{
  await ready(page);await open(page);await page.getByRole('button',{name:'仔细观察 · 感知 +1',exact:true}).click();await page.reload();await page.getByRole('button',{name:'继续未结算探索',exact:true}).click();await expect(page.getByRole('region',{name:'探索分支'})).toHaveCount(0);await expect(page.getByText('这片叶子的边缘有细齿，那边的更圆。',{exact:true})).toBeVisible()
  await preview(page);await page.getByRole('button',{name:'放弃本次探索'}).click();await page.getByRole('button',{name:'确认放弃，不保存'}).click();await expect(page.getByRole('status')).toContainText('已放弃本次探索');await page.keyboard.press('Escape');const abandoned=await snapshot(page);expect(abandoned.run.explorationCursor).toBe(0);expect(abandoned.run.actionPoints).toBe(6);expect(abandoned.facts).toHaveLength(0)
  await open(page);await expect(page.getByRole('heading',{name:'河岸植物',exact:true})).toBeVisible();await page.getByRole('button',{name:'直接结束 · 无数值收益'}).click();await preview(page);await page.reload();await page.getByRole('button',{name:'继续未结算探索',exact:true}).click();await expect(page.getByText('感知：20 → 20（实际 +0）',{exact:true})).toBeVisible()
  await page.setViewportSize({width:844,height:390});await page.locator('.settlement').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('08-preview-landscape.png')});await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'确认结算 · 消耗 2 行动点'})).toBeDisabled();await page.setViewportSize({width:1440,height:900})
  const old=await context.newPage();await continueGame(old);await old.getByRole('button',{name:'继续未结算探索',exact:true}).click();await expect(old.getByRole('button',{name:'确认结算 · 消耗 2 行动点'})).toBeEnabled()
  const before=await snapshot(page);await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='facts'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})
  await page.getByRole('button',{name:'确认结算 · 消耗 2 行动点'}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await snapshot(page)).toEqual(before);await confirm(page)
  await old.getByRole('button',{name:'确认结算 · 消耗 2 行动点'}).click();await expect(old.getByRole('alert')).toContainText('另一页面');await old.close();const done=await snapshot(page);expect(done.run.actionPoints).toBe(4);expect(done.run.explorationCursor).toBe(1);expect(done.run.daughter).toEqual(abandoned.run.daughter);expect(done.facts).toHaveLength(1)
})

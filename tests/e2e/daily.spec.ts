import { continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'

async function ready(page:Page){
  await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page)
  await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('independent');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'确认安排 · 0 币'}).click()
  await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')
}
async function snapshot(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const tx=db.transaction(['runs','history','commands','drafts'],'readonly')
  const all=(name:string)=>new Promise<any[]>((resolve,reject)=>{const r=tx.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const [runs,history,commands,drafts]=await Promise.all(['runs','history','commands','drafts'].map(all));db.close();return {run:runs![0],history,commands,drafts}
})}
async function openMap(page:Page){await page.getByRole('button',{name:'地图',exact:true}).click();await expect(page.getByRole('dialog',{name:'地图'})).toBeVisible()}
async function openShop(page:Page){await page.getByRole('button',{name:'商店',exact:true}).click();await expect(page.getByRole('dialog',{name:'商店',exact:true})).toBeVisible()}
const continueShopping=(page:Page)=>page.getByRole('button',{name:'继续选购'}).click()

test('已有反馈时慢速双击也只购买一次，随后独立单击和键盘仍可重复购买',async({page})=>{
  await page.setViewportSize({width:2200,height:1800});await ready(page);await openMap(page);await page.getByRole('button',{name:'米莉斯大集市',exact:true}).click()
  await openShop(page)
  const buy=page.getByRole('button',{name:'确认购买糖果 · 50 币'})
  await buy.click();await expect(page.getByRole('status')).toContainText('糖果数量 0 → 1')
  await continueShopping(page)
  const before=await snapshot(page)
  await buy.dblclick({delay:180});await expect(page.getByRole('status')).toContainText('糖果数量 1 → 2')
  const after=await snapshot(page);expect(after.run.inventory.candy).toBe(2);expect(after.run.money).toBe(2900);expect(after.history?.length).toBe(before.history!.length+1);expect(after.commands?.length).toBe(before.commands!.length+1)
  await continueShopping(page);await buy.click();await expect(page.getByRole('status')).toContainText('糖果数量 2 → 3')
  await continueShopping(page);await buy.focus();await page.keyboard.press('Enter');await expect(page.getByRole('status')).toContainText('糖果数量 3 → 4')
  expect((await snapshot(page)).run.inventory.candy).toBe(4)
  await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'商店',exact:true})).toBeFocused()
  await page.getByRole('button',{name:'背包',exact:true}).click()
  const use=page.getByRole('button',{name:'使用糖果',exact:true})
  await use.click();await expect(page.getByRole('status')).toContainText('糖果数量 4 → 3')
  await use.evaluate(button=>{(window as any).useClicks=[];button.addEventListener('click',event=>(window as any).useClicks.push((event as MouseEvent).detail))})
  await use.dblclick({delay:180});await expect(page.getByRole('status')).toContainText('糖果数量 3 → 2');expect(await page.evaluate(()=>(window as any).useClicks)).toEqual([1,2]);expect((await snapshot(page)).run.inventory.candy).toBe(2)
  await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'商店',exact:true})).toBeVisible()
  await openMap(page);await page.getByRole('button',{name:'家',exact:true}).click();const rest=page.getByRole('button',{name:'自由休息 · 1 行动点'})
  await rest.click();await expect(page.getByRole('status')).toContainText('行动点 6 → 5')
  await page.getByRole('button',{name:'返回场景'}).click();await expect(rest).toBeFocused()
  await rest.dblclick({delay:180});await expect(page.getByRole('status')).toContainText('行动点 5 → 4');expect((await snapshot(page)).run.actionPoints).toBe(4)
})

test('键盘进入免费地点，完整日常反馈、背包购买使用与刷新；旧入口整合',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await ready(page)
  const initial=await snapshot(page)
  await page.getByRole('button',{name:'地图',exact:true}).focus();await page.keyboard.press('Enter')
  await expect(page.getByRole('heading',{name:'地图',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'皇家学院',exact:true}).click()
  for(const name of ['米莉斯大集市','河畔风车广场','家']) { await openMap(page);await page.getByRole('button',{name,exact:true}).click() }
  expect(await snapshot(page)).toEqual(initial)
  await page.getByRole('button',{name:'自由休息 · 1 行动点'}).focus();await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('行动点 6 → 5（-1）');await expect(page.getByRole('status')).toContainText('自由休息不占课程位');await page.keyboard.press('Escape')
  await openMap(page);await page.getByRole('button',{name:'皇家学院',exact:true}).click();await page.getByRole('button',{name:'自习 · 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('智力 20 → 21（+1）');await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'运动 · 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('体魄 20 → 21（+1）');await page.keyboard.press('Escape')
  await openMap(page);await page.getByRole('button',{name:'河畔风车广场',exact:true}).click();await page.getByRole('button',{name:'观察人群 · 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('感知 20 → 21（+1）')
  const result=page.getByRole('dialog',{name:'观察人群',exact:true})
  await expect(result.locator('.narration-copy')).toContainText('在广场边留意来往的人')
  await expect(result.locator('.bust')).toHaveCount(0)
  await page.screenshot({path:info.outputPath('observe-story.png')})
  await result.getByRole('button',{name:'返回场景'}).click();await expect(page.getByRole('button',{name:'观察人群 · 1 行动点'})).toBeFocused()
  await openMap(page);await page.getByRole('button',{name:'米莉斯大集市',exact:true}).click()
  const notes=page.locator('.place-sign').getByRole('button',{name:'地点详情'}), dock=page.locator('.place-dock')
  const height=await dock.evaluate(el=>el.clientHeight), beforeShopping=await snapshot(page)
  await expect(dock.getByRole('button',{name:/地点详情|确认购买/})).toHaveCount(0)
  await notes.press('Enter');await expect(page.getByRole('dialog',{name:'地点详情'})).toContainText('购买不消耗行动点')
  await page.screenshot({path:info.outputPath('place-details.png')})
  await page.keyboard.press('Escape');await expect(notes).toBeFocused()
  await openShop(page);const candy=page.getByRole('radio',{name:'糖果'}),tea=page.getByRole('radio',{name:'花草茶'})
  await candy.press('ArrowDown');await expect(tea).toBeChecked()
  await page.screenshot({path:info.outputPath('market-shop.png')})
  await page.keyboard.press('Escape');expect(await snapshot(page)).toEqual(beforeShopping)
  await openShop(page);await candy.check();await page.getByRole('button',{name:'确认购买糖果 · 50 币'}).click();await expect(page.getByRole('status')).toContainText('金币 3000 → 2950（-50）')
  await continueShopping(page);await tea.check();await page.getByRole('button',{name:'确认购买花草茶 · 100 币'}).click();await expect(page.getByRole('dialog',{name:'购买结果'}).getByRole('status')).toContainText('金币 2950 → 2850（-100）')
  expect(await dock.evaluate(el=>el.clientHeight)).toBe(height)
  await page.screenshot({path:info.outputPath('purchase-result.png')})
  await page.reload();await page.getByRole('button',{name:'背包',exact:true}).click()
  for(const [name,effect] of [['糖果','心情 +5'],['花草茶','压力 −10']] as const) {
    const row=page.getByRole('listitem',{name,exact:true});await expect(row).toContainText('× 1');await expect(row).toContainText(effect)
  }
  await page.screenshot({path:info.outputPath('backpack-items.png')})
  await page.getByRole('button',{name:'使用糖果',exact:true}).click();await expect(page.getByRole('status')).toContainText('糖果数量 1 → 0（-1）')
  await page.getByRole('button',{name:'使用花草茶',exact:true}).click();await expect(page.getByRole('status')).toContainText('花草茶数量 1 → 0（-1）')
  const done=await snapshot(page);expect(done.run.actionPoints).toBe(2);expect(done.run.money).toBe(2850);expect(done.run.daughter.abilities).toEqual({physique:21,intellect:21,perception:21,charm:20});expect(done.history?.filter(r=>r.kind==='daily')).toHaveLength(8)
  await expect(page.getByText('背包里还没有日用品')).toBeVisible()
  await page.getByRole('tab',{name:'衣橱',exact:true}).click();await expect(page.getByRole('button',{name:/正在穿着/})).toBeVisible();await page.keyboard.press('Escape')
  await openMap(page);await page.getByRole('button',{name:'皇家学院',exact:true}).click();await page.getByRole('button',{name:'与同学交流',exact:true}).click();await expect(page.getByRole('button',{name:'听她讲小零件 · 预占 1 点'})).toBeVisible();await page.keyboard.press('Escape')
  await openMap(page);await page.getByRole('button',{name:'河畔风车广场',exact:true}).click();await page.getByRole('button',{name:'服装店',exact:true}).click();await expect(page.getByRole('heading',{name:'服装店',exact:true})).toBeVisible();await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'经历档案',exact:true}).click();await page.getByRole('button',{name:/^自由休息/}).click();await expect(page.getByRole('heading',{name:'第 1 月 · 自由休息'})).toBeVisible();await page.getByRole('button',{name:/^使用糖果/}).click();await expect(page.getByText(/糖果数量 1 → 0/)).toBeVisible();expect(errors).toEqual([])
})

test('购买/使用失败整体回滚，原意图重试，跨页陈旧操作无半成功',async({page,context})=>{
  await ready(page);await openMap(page);await page.getByRole('button',{name:'米莉斯大集市',exact:true}).click()
  async function fail(){await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='commands'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})}
  for(const label of ['确认购买糖果 · 50 币','使用糖果']){
    if(label==='使用糖果') {await page.keyboard.press('Escape');await page.getByRole('button',{name:'背包',exact:true}).click()} else await openShop(page)
    const before=await snapshot(page);await fail();await page.getByRole('button',{name:label,exact:true}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await snapshot(page)).toEqual(before)
    await page.getByRole('button',{name:label,exact:true}).dblclick();await expect(page.getByRole('status')).toContainText('糖果数量')
  }
  await page.keyboard.press('Escape')
  const retried=await snapshot(page);expect(retried.run.money).toBe(2950);expect(retried.run.inventory.candy).toBe(0);expect(retried.history?.filter(r=>r.kind==='daily')).toHaveLength(2)
  const other=await context.newPage();await continueGame(other);await openMap(other);await other.getByRole('button',{name:'米莉斯大集市',exact:true}).click()
  await openShop(page);await openShop(other);await page.getByRole('radio',{name:'花草茶'}).check()
  await page.getByRole('button',{name:'确认购买花草茶 · 100 币'}).click();await expect(page.getByRole('status')).toContainText('花草茶数量 0 → 1')
  const saved=await snapshot(page);await other.getByRole('button',{name:'确认购买糖果 · 50 币'}).click();await expect(other.getByRole('alert')).toContainText('另一页面');expect(await snapshot(page)).toEqual(saved)
  await other.keyboard.press('Escape');await other.getByRole('button',{name:'地点详情'}).click()
  await other.getByRole('button',{name:'重新读取日常进度'}).click();await other.keyboard.press('Escape')
  await openShop(other);await other.getByRole('button',{name:'确认购买糖果 · 50 币'}).click();await expect(other.getByRole('status')).toContainText('糖果数量 0 → 1');await other.close()
  await page.keyboard.press('Escape');await openMap(page);await page.getByRole('button',{name:'家',exact:true}).click()
  const rest=page.getByRole('button',{name:'自由休息 · 1 行动点'})
  await fail();await rest.click();await expect(page.getByRole('dialog',{name:'自由休息'}).getByRole('alert')).toContainText('旧进度未改变')
  await page.getByRole('button',{name:'重新读取日常进度'}).click();await expect(rest).toBeFocused()
  await rest.click();await expect(page.getByRole('status')).toContainText('行动点 6 → 5')
})

test('触控横屏、竖屏与互动锁；导航不改当前互动地点或草稿',async({browser},info)=>{
  const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true}),page=await context.newPage()
  try{
    await ready(page);await openMap(page);await page.getByRole('button',{name:'皇家学院',exact:true}).tap();await page.screenshot({path:info.outputPath('06-academy-landscape.png')})
    await page.getByRole('button',{name:'自习 · 1 行动点'}).tap();await expect(page.getByRole('status')).toContainText('智力 20 → 21');await expect(page.getByRole('status')).toBeInViewport();await page.screenshot({path:info.outputPath('06-result-landscape.png')});await page.getByRole('button',{name:'返回场景'}).tap()
    await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'运动 · 1 行动点'})).toBeDisabled()
    await openMap(page);await page.getByRole('button',{name:'米莉斯大集市',exact:true}).tap();await openShop(page);await expect(page.getByRole('button',{name:'确认购买糖果 · 50 币'})).toBeDisabled();await expect(page.getByRole('note',{name:'操作限制'})).toBeVisible();await expect(page.getByRole('note',{name:'操作限制'})).toHaveText('请转为横屏后再进行养成操作。')
    await page.setViewportSize({width:844,height:390});await expect(page.getByRole('button',{name:'确认购买糖果 · 50 币'})).toBeInViewport();await page.screenshot({path:info.outputPath('shop-landscape.png')});await page.getByRole('button',{name:'确认购买糖果 · 50 币'}).tap();await expect(page.getByRole('status')).toContainText('糖果数量 0 → 1');await page.getByRole('button',{name:'返回集市'}).tap();await openMap(page);await page.getByRole('button',{name:'皇家学院',exact:true}).tap();await page.getByRole('button',{name:'与同学交流',exact:true}).tap();await page.getByRole('button',{name:'听她讲小零件 · 预占 1 点'}).tap();await expect(page.getByRole('button',{name:'结束交流，查看结算预览'})).toBeVisible();await page.keyboard.press('Escape')
    const pending=await snapshot(page)
    await expect(page.getByRole('button',{name:'结束本月',exact:true})).toBeDisabled()
    for(const name of ['皇家学院','米莉斯大集市','河畔风车广场','家']) {await openMap(page);await page.getByRole('button',{name,exact:true}).tap()}
    await expect(page.getByRole('button',{name:'自由休息 · 1 行动点'})).toBeDisabled();expect(await snapshot(page)).toEqual(pending)
    await openMap(page);await page.getByRole('button',{name:'米莉斯大集市',exact:true}).tap();await openShop(page);await expect(page.getByRole('button',{name:'确认购买糖果 · 50 币'})).toBeDisabled();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await page.keyboard.press('Escape');await page.getByRole('button',{name:'背包',exact:true}).tap()
    await expect(page.getByRole('button',{name:'使用糖果',exact:true})).toBeDisabled()
    expect(await snapshot(page)).toEqual(pending)
    await page.keyboard.press('Escape');await expect(page.getByRole('region',{name:'日用品柜台'})).toBeVisible()
    await expect(page.getByRole('button',{name:'继续未结算交流',exact:true})).toHaveCount(0);await page.getByRole('button',{name:/前往皇家学院/}).tap();await expect(page.getByRole('dialog')).toHaveCount(0);await page.getByRole('button',{name:'继续未结算交流',exact:true}).tap();await expect(page.getByText('皇家学院 · 扮演女儿',{exact:true})).toBeVisible()
  }finally{await context.close()}
})

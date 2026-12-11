import { visit, continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
async function ready(page:Page){
  await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page)
  await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('considerate');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')
}
async function snapshot(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const tx=db.transaction(['runs','drafts','history','facts','commands'],'readonly')
  const all=(store:string)=>new Promise<any[]>((resolve,reject)=>{const r=tx.objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const [runs,drafts,history,facts,commands]=await Promise.all(['runs','drafts','history','facts','commands'].map(all));db.close();return {run:runs![0],drafts:drafts!,history:history!,facts:facts!,commands:commands!}
})}
test('亲子交流预览与跨页恢复，失败回滚后确认一次；人物资料锁与正式历史过滤',async({page,context},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await ready(page)
  await page.getByRole('button',{name:'与女儿交流',exact:true}).click();await page.getByRole('button',{name:'聊聊今天 · 预占 1 点'}).click()
  await expect(page.getByTestId('action-points')).toContainText('可用 5 / 预占 1')
  await expect(page.getByText('那你听我讲的时候，先别忙别的好不好？我才刚讲到这里呢。',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'结束交流，查看结算预览'}).click()
  await expect(page.getByText('亲子感情：50 → 51（实际 +1）')).toBeVisible()
  await page.locator('.settlement').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('05-parent-preview.png')})
  const preview=await snapshot(page);expect(preview.run.daughter.parentBond).toBe(50);expect(preview.facts).toHaveLength(0)
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'设置',exact:true}).click()
  await expect(page.getByRole('button',{name:'保存个人资料'})).toBeDisabled();await page.getByText('模型与连接设置',{exact:true}).click();await expect(page.getByText('启用 AI',{exact:false}).first()).toBeVisible();await page.keyboard.press('Escape')
  await page.reload();await page.getByRole('button',{name:'继续未结算交流',exact:true}).click();await expect(page.getByText('亲子感情：50 → 51（实际 +1）')).toBeVisible()
  const other=await context.newPage();await continueGame(other);await other.getByRole('button',{name:'继续未结算交流',exact:true}).click();await expect(other.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeEnabled()
  await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='facts'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})
  await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await snapshot(page)).toEqual(preview)
  await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('交流已保存')
  await other.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(other.getByRole('alert')).toContainText('另一页面');await other.close()
  const saved=await snapshot(page);expect(saved.run.actionPoints).toBe(5);expect(saved.run.daughter.parentBond).toBe(51);expect(saved.drafts).toHaveLength(0);expect(saved.facts).toHaveLength(1);expect(saved.facts[0].knownBy).toEqual(['parent','daughter'])
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'经历档案',exact:true}).click()
  await page.getByRole('combobox',{name:'参与人物',exact:true}).selectOption('parent');await page.getByText('展开完整对话',{exact:true}).click()
  await expect(page.getByText('那你听我讲的时候，先别忙别的好不好？我才刚讲到这里呢。',{exact:true})).toBeVisible()
  await page.getByRole('combobox',{name:'月份',exact:true}).selectOption('1');await expect(page.getByText('该筛选下还没有正式经历。')).toBeVisible()
  expect(errors).toEqual([])
})
test('三位同学固定文本、不同说话者与知情边界；横屏预览与竖屏门禁',async({page},info)=>{
  await page.setViewportSize({width:844,height:390});await ready(page)
  const topics=['听她讲小零件','聊聊回家后的忙碌','不谈交换的闲聊']
  const lines=['只是平时用的小工具。这片垫圈很薄，掉了就不太好找。','对，也别一口气把什么都揽下来。家里还等着我，今天就先聊到这里。','我现在倒不算忙。只是如果有请求，早点讲清楚，彼此都省事。']
  const targets=['jocelyn','hudson','berenice']
  await visit(page,'皇家学院');
  for(let i=0;i<3;i++){
    await page.getByRole('button',{name:'与同学交流',exact:true}).click()
    if(i===0)await page.screenshot({path:info.outputPath('05-academy-landscape.png')})
    await page.getByRole('button',{name:`${topics[i]} · 预占 1 点`,exact:true}).click()
    await expect(page.getByText(lines[i]!,{exact:true})).toBeVisible()
    await page.setViewportSize({width:1440,height:1800})
    await page.locator('.transcript').screenshot({path:info.outputPath(`05-${targets[i]}-dialogue.png`)})
    await page.setViewportSize({width:844,height:390})
    const initial=await snapshot(page);expect(initial.drafts[0].playerRole).toBe('daughter');expect(initial.drafts[0].participantIds).toEqual(['daughter',targets[i]])
    await page.getByRole('button',{name:'结束交流，查看结算预览'}).click()
    if(i===0){await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeDisabled();await page.setViewportSize({width:844,height:390})}
    await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('交流已保存');await page.keyboard.press('Escape')
  }
  const state=await snapshot(page);expect(state.run.actionPoints).toBe(3);for(const target of targets)expect(state.run.relationships[target].affection).toBe(1)
  expect(state.facts.every(f=>!f.knownBy.includes('parent'))).toBe(true)
  await page.getByRole('button',{name:'成长档案',exact:true}).click();await page.getByRole('button',{name:'人际关系',exact:true}).click();await expect(page.locator('.relationship-list dd').filter({hasText:/1 · 认识.*只看不碰/})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
test('放弃删除草稿和预览而保留独立购买；关页重开不会隐式生成历史',async({page,context})=>{
  await ready(page);await visit(page,'河畔风车广场');await page.getByRole('button',{name:'服装店',exact:true}).click();await page.getByRole('button',{name:'购买 · 300 币'}).click();await expect(page.getByRole('status')).toContainText('购买已保存');await page.keyboard.press('Escape')
  await visit(page,'家');await page.getByRole('button',{name:'与女儿交流',exact:true}).click();await page.getByRole('button',{name:'聊聊今天 · 预占 1 点'}).click();await page.getByRole('button',{name:'结束交流，查看结算预览'}).click()
  await page.getByRole('button',{name:'放弃本次交流'}).click();await page.getByRole('button',{name:'确认放弃，不保存'}).click();await expect(page.getByRole('status')).toContainText('预占行动点已释放')
  const state=await snapshot(page);expect(state.run.actionPoints).toBe(6);expect(state.run.money).toBe(2700);expect(state.run.ownedGarments).toContain('berry-dress');expect(state.facts).toHaveLength(0);expect(state.history.filter(r=>r.kind==='interaction')).toHaveLength(0)
  await page.close();const reopened=await context.newPage();await continueGame(reopened);await expect(reopened.getByTestId('money')).toHaveText('金币 2700');await expect(reopened.getByRole('button',{name:'与女儿交流',exact:true})).toBeVisible()
})

import { continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
async function ready(page:Page){await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page);await month(page)}
async function month(page:Page){await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('considerate');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')}
async function advance(page:Page,final=false){await page.getByRole('button',{name:'结束本月',exact:true}).click();await page.getByRole('button',{name:'确认结束本月',exact:true}).click();if(final){await expect(page.getByRole('heading',{name:'事件进展与未解决事项'})).toBeVisible();return}await expect(page.getByRole('button',{name:'确认本月方针',exact:true})).toBeVisible();await page.keyboard.press('Escape');await month(page)}
const titles=['先把话说在前面','一本薄书，一本厚书','下次还找不找你']
async function open(page:Page,node:number){await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:node===1?'河畔风车广场':'皇家学院',exact:true}).click();await page.getByRole('button',{name:`查看事件 · ${titles[node]}`,exact:true}).click()}
async function start(page:Page,node:number){await open(page,node);await page.getByRole('button',{name:'开始事件 · 预占 1 点'}).click();await expect(page.getByRole('region',{name:'事件分支'})).toBeVisible()}
async function preview(page:Page){await page.getByRole('button',{name:'结束事件，查看结算预览'}).click()}
async function confirm(page:Page){await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('事件已保存')}
async function complete(page:Page,node:number,choice:string){await start(page,node);await page.getByRole('button',{name:choice,exact:true}).click();await preview(page);await confirm(page);await page.keyboard.press('Escape')}
async function snapshot(page:Page){return page.evaluate(async()=>{const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)}),names=['runs','history','facts','drafts','commands'],tx=db.transaction(names,'readonly'),rows=await Promise.all(names.map(name=>new Promise<any[]>(resolve=>{const r=tx.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)})));db.close();return {run:rows[0]![0],history:rows[1]!,facts:rows[2]!,drafts:rows[3]!,commands:rows[4]!}})}
const cases=[
  {node:0,id:'b1-voluntary',choice:'共同确认：双方自愿即可交换',h:6,b:6},
  {node:0,id:'b1-conditions',choice:'共同确认：先明确书况与条件',h:6,b:6},
  {node:0,id:'b1-exit',choice:'礼貌退出这次合作',h:0,b:0},
  {node:1,id:'b2-observe',choice:'遵守原约定，让哈德森按时回家',h:6,b:6},
  {node:1,id:'b2-adjust',choice:'征得所有受影响者同意后调整',h:6,b:6},
  {node:1,id:'b2-rule',choice:'单方面改规则，仍尊重回家时间',h:0,b:-5},
  {node:1,id:'b2-time',choice:'沿用规则，却强留哈德森',h:-5,b:0},
  {node:1,id:'b2-both',choice:'单方面改规则，并强留哈德森',h:-5,b:-5},
  {node:1,id:'b2-exit',choice:'礼貌退出这次合作',h:0,b:0},
  {node:2,id:'b3-continue',choice:'尊重各自意见，商量继续',h:6,b:6},
  {node:2,id:'b3-adjust',choice:'修改分工后再考虑',h:6,b:6},
  {node:2,id:'b3-stop',choice:'谈妥友好停止，不再一起办',h:6,b:6},
  {node:2,id:'b3-hudson',choice:'无视哈德森意见，强求继续',h:-5,b:0},
  {node:2,id:'b3-berenice',choice:'无视贝雷妮丝意见，强求继续',h:0,b:-5},
  {node:2,id:'b3-both',choice:'无视两人意见，强求继续',h:-5,b:-5},
  {node:2,id:'b3-exit',choice:'礼貌退出这次合作',h:0,b:0},
]
for(const route of cases)test(`交换角完整分支 ${route.id}`,async({page},info)=>{
  await ready(page)
  if(route.node>0){await complete(page,0,route.id==='b2-adjust'||route.id==='b2-rule'?'共同确认：先明确书况与条件':'共同确认：双方自愿即可交换');await advance(page)}
  if(route.node>1){await complete(page,1,route.id==='b3-adjust'?'遵守原约定，让哈德森按时回家':route.id==='b3-continue'?'沿用规则，却强留哈德森':'单方面改规则，并强留哈德森');await advance(page)}
  const before=await snapshot(page);await start(page,route.node);await expect(page.locator('.talk-context')).toContainText(route.node===1?'河畔风车广场':'学院');await page.getByRole('button',{name:route.choice,exact:true}).click();await expect(page.getByRole('region',{name:'事件分支'})).toHaveCount(0)
  await page.setViewportSize({width:1440,height:2600});await page.locator('.transcript').screenshot({path:info.outputPath(`10-${route.id}.png`)});await page.setViewportSize({width:1440,height:900});await preview(page)
  const pending=await snapshot(page);expect(pending.run.actionPoints).toBe(before.run.actionPoints);expect(pending.run.chains.exchange).toEqual(before.run.chains.exchange)
  await expect(page.locator('.settlement')).toContainText('哈德森·坎贝尔好感');await expect(page.locator('.settlement')).toContainText('贝雷妮丝·勒费弗尔好感');await confirm(page)
  const done=await snapshot(page);expect(done.run.chains.exchange.status).toBe(route.choice==='礼貌退出这次合作'?'exited':route.node===2?'completed':'active');expect(done.run.chains.exchange.submitted).toHaveLength(route.node+1);expect(done.run.actionPoints).toBe(before.run.actionPoints-1)
  for(const [person,delta] of [['hudson',route.h],['berenice',route.b]] as const)expect(done.run.relationships[person].affection).toBe(Math.max(0,before.run.relationships[person].affection+delta))
  expect(done.run.money).toBe(before.run.money);expect(done.run.inventory).toEqual(before.run.inventory);expect(done.run.daughter).toEqual(before.run.daughter);expect(done.run.chains.windmill).toEqual(before.run.chains.windmill)
  const row=done.run.chains.exchange.submitted.at(-1),fact=done.facts.find(f=>f.sourceRecordId===row.recordId);expect(fact.knownBy).toEqual(['daughter','hudson','berenice']);expect(fact.text).not.toContain('小风车')
  if(route.id==='b3-continue')expect(row.outcome.intentions).toEqual({hudson:'reconsider',berenice:'continue'})
})
test('双人预览刷新、失败重试与陈旧页面；暂缓放弃无资源变化、两链独立',async({page,context},info)=>{
  await ready(page);const initial=await snapshot(page);await open(page,0);await page.getByRole('button',{name:'以后再说 · 不消耗资源'}).click();expect(await snapshot(page)).toEqual(initial)
  await start(page,0);await page.getByRole('button',{name:'共同确认：双方自愿即可交换',exact:true}).click();await page.getByRole('button',{name:'放弃本次事件'}).click();await page.getByRole('button',{name:'确认放弃，不保存'}).click();await expect(page.getByRole('status')).toContainText('已放弃本次事件');await page.keyboard.press('Escape');expect((await snapshot(page)).run.actionPoints).toBe(6)
  await start(page,0);await page.getByRole('button',{name:'共同确认：先明确书况与条件',exact:true}).click();await preview(page);await page.reload();await page.getByRole('button',{name:'继续未结算事件',exact:true}).click();await expect(page.locator('.settlement')).toContainText('共同确认一次有限试办');await expect(page.locator('.settlement').getByText(/^共同确认一次有限试办/)).toHaveCount(1)
  await page.setViewportSize({width:844,height:390});await page.locator('.settlement').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('10-preview-landscape.png')});await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeDisabled();await page.setViewportSize({width:1440,height:900})
  const old=await context.newPage();await continueGame(old);await old.getByRole('button',{name:'继续未结算事件',exact:true}).click();await expect(old.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeEnabled()
  const pending=await snapshot(page);await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='facts'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})
  await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await snapshot(page)).toEqual(pending);await confirm(page);await old.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(old.getByRole('alert')).toContainText('另一页面');await old.close();await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'河畔风车广场',exact:true}).click();await expect(page.getByRole('button',{name:'查看事件 · 一本薄书，一本厚书'})).toBeDisabled();await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'皇家学院',exact:true}).click();await page.getByRole('button',{name:'查看事件 · 她把工具袋挪开了一点'}).click();await page.getByRole('button',{name:'开始事件 · 预占 1 点'}).click();await page.getByRole('button',{name:'坐下来陪她讲解',exact:true}).click();await preview(page);await confirm(page);await page.keyboard.press('Escape');expect((await snapshot(page)).run.actionPoints).toBe(4)
  await advance(page);await complete(page,1,'沿用规则，却强留哈德森');await advance(page);await complete(page,2,'谈妥友好停止，不再一起办');await page.getByRole('button',{name:'与同学交流',exact:true}).click();await expect(page.getByRole('button',{name:/预占 1 点/})).toHaveCount(3);await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'经历档案',exact:true}).click();const entry=page.locator('.history-panel article').filter({has:page.getByRole('heading',{name:'第 3 月 · 下次还找不找你',exact:true})});await expect(entry.getByText(/^哈德森：不再一起办；贝雷妮丝/)).toHaveCount(1);await page.keyboard.press('Escape')
  for(let i=0;i<3;i++)await advance(page);await advance(page,true);await expect(page.getByRole('dialog').getByText(/《交换角的规矩》：阶段结束（已提交 3\/3 节点）/)).toBeVisible();await expect(page.getByRole('dialog').getByText(/《停在半圈的小风车》：尚未完成（已提交 1\/3 节点）/)).toBeVisible();await page.getByRole('heading',{name:'事件进展与未解决事项'}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('10-review-mixed.png')})
})
test('延期4/5/6两链并行，礼貌退出另一链仍推进；完成和退出真实回顾',async({page},info)=>{
  await ready(page);for(let i=0;i<3;i++)await advance(page);await complete(page,0,'共同确认：双方自愿即可交换')
  await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'皇家学院',exact:true}).click();await page.getByRole('button',{name:'查看事件 · 她把工具袋挪开了一点'}).click();await page.getByRole('button',{name:'开始事件 · 预占 1 点'}).click();await page.getByRole('button',{name:'礼貌退出这次合作'}).click();await preview(page);await confirm(page);await page.keyboard.press('Escape')
  await advance(page);await complete(page,1,'征得所有受影响者同意后调整');await advance(page);await complete(page,2,'修改分工后再考虑');await advance(page,true);await expect(page.getByRole('dialog').getByText(/《交换角的规矩》：阶段结束（已提交 3\/3 节点）/)).toBeVisible();await expect(page.getByRole('dialog').getByText(/《停在半圈的小风车》：已退出（已提交 1\/3 节点）/)).toBeVisible();expect((await snapshot(page)).run.chains.exchange.submitted.map((s:any)=>s.monthIndex)).toEqual([3,4,5]);await page.getByRole('heading',{name:'事件进展与未解决事项'}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('10-review-delayed.png')})
})
test('交换角未完成和退出不补演，刷新回顾不重领',async({page,context},info)=>{
  await ready(page);await complete(page,0,'共同确认：先明确书况与条件');for(let i=0;i<5;i++)await advance(page);await advance(page,true);await expect(page.getByRole('dialog').getByText(/《交换角的规矩》：尚未完成（已提交 1\/3 节点）/)).toBeVisible();const before=await snapshot(page);await page.reload();await page.getByRole('button',{name:'半年回顾',exact:true}).click();await expect(page.getByRole('dialog').getByText(/《交换角的规矩》：尚未完成（已提交 1\/3 节点）/)).toBeVisible();expect(await snapshot(page)).toEqual(before);await page.getByRole('heading',{name:'事件进展与未解决事项'}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('10-review-unfinished.png')})

  const other=await context.browser()!.newContext({baseURL:new URL(page.url()).origin,viewport:{width:1440,height:900}}),exited=await other.newPage();await ready(exited);await complete(exited,0,'礼貌退出这次合作');for(let i=0;i<5;i++)await advance(exited);await advance(exited,true);await expect(exited.getByRole('dialog').getByText(/《交换角的规矩》：已退出（已提交 1\/3 节点）/)).toBeVisible();expect((await snapshot(exited)).run.chains.exchange.submitted).toHaveLength(1);await other.close()
})

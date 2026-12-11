import { continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
async function ready(page:Page){await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page);await month(page)}
async function month(page:Page){await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('considerate');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')}
async function advance(page:Page,final=false){await page.getByRole('button',{name:'结束本月',exact:true}).click();await page.getByRole('button',{name:'确认结束本月',exact:true}).click();if(final){await expect(page.getByRole('heading',{name:'事件进展与未解决事项'})).toBeVisible();return}await expect(page.getByRole('button',{name:'确认本月方针',exact:true})).toBeVisible();await page.keyboard.press('Escape');await month(page)}
const titles=['她把工具袋挪开了一点','只给谁看','不用每次都转满一圈']
async function open(page:Page,node:number,place='皇家学院'){await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:place,exact:true}).click();await page.getByRole('button',{name:`查看事件 · ${titles[node]}`,exact:true}).click()}
async function start(page:Page,node:number,place='皇家学院'){await open(page,node,place);await page.getByRole('button',{name:'开始事件 · 预占 1 点'}).click();await expect(page.getByRole('region',{name:'事件分支'})).toBeVisible()}
async function preview(page:Page){await page.getByRole('button',{name:'结束事件，查看结算预览'}).click()}
async function confirm(page:Page){await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('事件已保存')}
async function complete(page:Page,node:number,choice:string,place='皇家学院'){await start(page,node,place);await page.getByRole('button',{name:choice,exact:true}).click();await preview(page);await confirm(page);await page.keyboard.press('Escape')}
async function snapshot(page:Page){return page.evaluate(async()=>{const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)}),names=['runs','history','facts','drafts','commands'],tx=db.transaction(names,'readonly'),rows=await Promise.all(names.map(name=>new Promise<any[]>(resolve=>{const r=tx.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)})));db.close();return {run:rows[0]![0],history:rows[1]!,facts:rows[2]!,drafts:rows[3]!,commands:rows[4]!}})}
const cases=[
  {node:0,id:'a1-observe',choice:'按她的说明一起观察',result:'active',delta:6,line:'是小轴这里在蹭。不是靠多加一点魔力就能解决的，我还要慢慢调。'},
  {node:0,id:'a1-listen',choice:'坐下来陪她讲解',result:'active',delta:6,line:'那你说说看。我要是帮忙，该扶哪里？'},
  {node:0,id:'a1-dismantle',choice:'未经同意强行拆动',result:'active',delta:0,line:'我说过先不要拆。原来只是轴在蹭，现在这里也松了。'},
  {node:0,id:'a1-exit',choice:'礼貌退出这次合作',result:'exited',delta:0,line:'嗯……知道了。我会自己慢慢弄。平时还是可以说话的。'},
  {node:1,id:'a2-private',choice:'约在学院，只给两人看',result:'active',delta:6,line:'嗯，这样我比较安心。要改主意的话，先和我商量。'},
  {node:1,id:'a2-square',choice:'征得同意，在广场安静试转',result:'active',delta:6,line:'嗯，我同意。下次带它过去。'},
  {node:1,id:'a2-breach',choice:'坚持公开围观，结束合作',result:'exited',delta:-5,line:'那这次就不一起做了。小风车我自己带回去。'},
  {node:1,id:'a2-exit',choice:'礼貌退出这次合作',result:'exited',delta:0,line:'嗯……知道了。我会自己慢慢弄。平时还是可以说话的。'},
  {node:2,id:'a3-stable',choice:'兑现约定，调成缓慢稳定',result:'completed',delta:12,line:'嗯。你记得我们说的话……我很高兴。'},
  {node:2,id:'a3-intermittent',choice:'兑现约定，保留偶尔停顿',result:'completed',delta:12,line:'那先这样。以后想到别的办法，还能慢慢试。'},
  {node:2,id:'a3-break',choice:'违背分享约定，招呼围观',result:'completed',delta:-5,line:'不是说了只有我们两个人吗？'},
  {node:2,id:'a3-exit',choice:'礼貌退出这次合作',result:'exited',delta:0,line:'嗯……知道了。我会自己慢慢弄。平时还是可以说话的。'},
]
for(const route of cases)test(`小风车完整分支 ${route.id}`,async({page},info)=>{
  await ready(page)
  if(route.node>0){await complete(page,0,(route.id==='a2-private'||route.id==='a3-stable')?'未经同意强行拆动':'坐下来陪她讲解');await advance(page)}
  if(route.node>1){await complete(page,1,route.id==='a3-stable'?'征得同意，在广场安静试转':'约在学院，只给两人看');await advance(page)}
  const before=await snapshot(page);await start(page,route.node,route.id==='a3-stable'?'河畔风车广场':'皇家学院');if(route.id==='a2-private')await expect(page.getByText('上次你没有问我就拆开了它……松掉的地方我重新固定了。今天要动哪里，先和我说，好吗？',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:route.choice,exact:true}).click();await expect(page.getByText(route.line,{exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'事件分支'})).toHaveCount(0)
  await page.setViewportSize({width:1440,height:2200});await page.locator('.transcript').screenshot({path:info.outputPath(`09-${route.id}.png`)});await page.setViewportSize({width:1440,height:900});await preview(page)
  await confirm(page);const done=await snapshot(page);expect(done.run.chains.windmill.status).toBe(route.result);expect(done.run.chains.windmill.submitted).toHaveLength(route.node+1);expect(done.run.actionPoints).toBe(before.run.actionPoints-1);expect(done.run.money).toBe(before.run.money);expect(done.run.relationships.jocelyn.affection-before.run.relationships.jocelyn.affection).toBe(route.delta);expect(done.run.daughter).toEqual(before.run.daughter);expect(done.run.inventory).toEqual(before.run.inventory)
})
test('暂缓无写入、放弃不发生、同月门禁；刷新预览与存储失败不重领，退出仍可聊天',async({page,context},info)=>{
  await ready(page);const before=await snapshot(page);await open(page,0);await page.getByRole('button',{name:'以后再说 · 不消耗资源'}).click();expect(await snapshot(page)).toEqual(before)
  await start(page,0);await page.getByRole('button',{name:'未经同意强行拆动',exact:true}).click();await page.getByRole('button',{name:'放弃本次事件'}).click();await page.getByRole('button',{name:'确认放弃，不保存'}).click();await expect(page.getByRole('status')).toContainText('已放弃本次事件');await page.keyboard.press('Escape');expect((await snapshot(page)).run.chains.windmill.submitted).toHaveLength(0)
  await start(page,0);await page.getByRole('button',{name:'坐下来陪她讲解',exact:true}).click();await preview(page);await page.reload();await page.getByRole('button',{name:'继续未结算事件',exact:true}).click();await expect(page.getByText('乔斯琳·卡特好感：0 → 6（实际 +6；基础 +5）',{exact:true})).toBeVisible()
  await page.setViewportSize({width:844,height:390});await page.locator('.settlement').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('09-preview-landscape.png')});await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeDisabled();await page.setViewportSize({width:1440,height:900})
  const old=await context.newPage();await continueGame(old);await old.getByRole('button',{name:'继续未结算事件',exact:true}).click();await expect(old.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeEnabled()
  const pending=await snapshot(page);await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='facts'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})
  await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await snapshot(page)).toEqual(pending);await confirm(page);await old.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(old.getByRole('alert')).toContainText('另一页面');await old.close();await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'皇家学院',exact:true}).click();await expect(page.getByRole('button',{name:'查看事件 · 只给谁看'})).toBeDisabled();await page.getByText('地点详情',{exact:true}).click();await expect(page.getByText('这次约定最早下个月继续；本月仍可普通交流。')).toBeVisible();await page.keyboard.press('Escape');await advance(page);await complete(page,1,'礼貌退出这次合作')
  await page.getByRole('button',{name:'与同学交流',exact:true}).click();await expect(page.getByRole('button',{name:'听她讲小零件 · 预占 1 点'})).toBeEnabled();await page.keyboard.press('Escape');await page.reload();await page.getByRole('button',{name:'经历档案',exact:true}).click();await expect(page.getByRole('heading',{name:'第 2 月 · 只给谁看',exact:true})).toBeVisible()
})
test('延期4/5/6月完整链与半年真实回顾；不补演未完成',async({page},info)=>{
  await ready(page);for(let i=0;i<3;i++)await advance(page);await complete(page,0,'坐下来陪她讲解');await advance(page);await complete(page,1,'约在学院，只给两人看');await advance(page);await complete(page,2,'兑现约定，保留偶尔停顿');await advance(page,true)
  await expect(page.getByRole('dialog').getByText(/《停在半圈的小风车》：阶段结束（已提交 3\/3 节点）/)).toBeVisible();await page.getByRole('heading',{name:'事件进展与未解决事项'}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('09-review-completed.png')});expect((await snapshot(page)).run.chains.windmill.submitted.map((row:any)=>row.monthIndex)).toEqual([3,4,5])
})
test('半年结束保留未完成和退出两种实际状态',async({page,context},info)=>{
  await ready(page);await complete(page,0,'未经同意强行拆动');for(let i=0;i<5;i++)await advance(page);await advance(page,true);await expect(page.getByRole('dialog').getByText(/《停在半圈的小风车》：尚未完成（已提交 1\/3 节点）/)).toBeVisible();await expect(page.getByRole('dialog').getByText(/曾擅自拆动，造成局部损伤与不安。/)).toBeVisible();await page.getByRole('heading',{name:'事件进展与未解决事项'}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('09-review-unfinished.png')});expect((await snapshot(page)).run.chains.windmill.submitted).toHaveLength(1)
  const other=await context.browser()!.newContext({baseURL:new URL(page.url()).origin,viewport:{width:1440,height:900}});const exited=await other.newPage();await ready(exited);await complete(exited,0,'礼貌退出这次合作');for(let i=0;i<5;i++)await advance(exited);await advance(exited,true);await expect(exited.getByRole('dialog').getByText(/《停在半圈的小风车》：已退出（已提交 1\/3 节点）/)).toBeVisible();expect((await snapshot(exited)).run.chains.windmill.submitted).toHaveLength(1);await other.close()
})

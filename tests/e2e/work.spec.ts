import { continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
async function ready(page:Page,painting=false){
  await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page)
  await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('independent');await page.getByRole('button',{name:'确认本月方针'}).click()
  if(painting){for(let i=1;i<=3;i++)await page.getByRole('combobox',{name:`第 ${i} 位`,exact:true}).selectOption('painting');await page.getByRole('button',{name:'确认安排 · 300 币'}).click()}
  else await page.getByRole('button',{name:'本月逃课',exact:true}).click()
  await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')
}
async function snapshot(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const tx=db.transaction(['runs','history','commands','drafts','facts'],'readonly'),names=['runs','history','commands','drafts','facts']
  const rows=await Promise.all(names.map(name=>new Promise<any[]>((resolve,reject)=>{const r=tx.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})));db.close();return {run:rows[0]![0],history:rows[1]!,commands:rows[2]!,drafts:rows[3]!,facts:rows[4]!}
})}
async function openWork(page:Page,place:string,job:string){await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:place,exact:true}).click();await page.getByRole('button',{name:`选择${job}`,exact:true}).click();await page.getByRole('button',{name:`开始${job} · 预占 1 点`}).click();await expect(page.getByRole('button',{name:'结束工作，查看结算预览'})).toBeVisible()}
async function seed(page:Page,painting:number,stress:number){await page.evaluate(async({painting,stress})=>{const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)});const tx=db.transaction('runs','readwrite'),store=tx.objectStore('runs'),r=store.getAll();r.onsuccess=()=>{const run=r.result[0];run.daughter.specialties.painting=painting;run.daughter.stress=stress;run.revision++;store.put(run)};await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)});db.close()},{painting,stress});await page.reload()}

test('三课实际解锁速写，从三地点完成三工作，完整原文与工资压力回看',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await ready(page,true)
  const before=await snapshot(page);expect(before.run.daughter.specialties.painting).toBe(30)
  for(const [place,job,id,pay] of [['河畔风车广场','速写摊','sketch',300],['米莉斯大集市','摊位帮工','market',200],['皇家学院','书架整理','library',200]] as const){
    const start=await snapshot(page);await openWork(page,place,job);expect((await snapshot(page)).run.money).toBe(start.run.money)
    const dialog=page.getByRole('dialog',{name:job,exact:true})
    await expect(dialog.locator('.player .plaque').first()).toHaveText('梅芙')
    await expect(dialog.locator('.narration').first()).toBeVisible()
    if(id==='market') await page.screenshot({path:info.outputPath('market-work.png')})
    await page.setViewportSize({width:1440,height:1800});await page.locator('.transcript').screenshot({path:info.outputPath(`07-${id}-transcript.png`)});await page.setViewportSize({width:1440,height:900})
    await page.getByRole('button',{name:'结束工作，查看结算预览'}).click();await expect(page.getByText(`金币：${start.run.money} → ${start.run.money+pay}（工资 +${pay}）`,{exact:true})).toBeVisible()
    await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('工作已保存');await page.keyboard.press('Escape')
  }
  const done=await snapshot(page);expect(done.run.money).toBe(3400);expect(done.run.actionPoints).toBe(3);expect(done.run.daughter.stress).toBe(30);expect(done.run.daughter.abilities).toEqual(before.run.daughter.abilities);expect(done.run.inventory).toEqual(before.run.inventory);expect(done.run.relationships).toEqual(before.run.relationships);expect(done.run.profile.jobId).toBe('porter');expect(done.facts).toHaveLength(3)
  await page.reload();await page.getByRole('button',{name:'经历档案',exact:true}).click();await page.getByRole('button',{name:/^速写摊/}).click();await expect(page.getByRole('heading',{name:'第 1 月 · 速写摊'})).toBeVisible();await page.locator('article').filter({has:page.getByRole('heading',{name:'第 1 月 · 速写摊',exact:true})}).getByText('展开完整对话',{exact:true}).click();await expect(page.getByText('不用一直绷着。我先画大形，细的地方稍后再看。',{exact:true})).toBeVisible();expect(errors).toEqual([])
})

test('绘画29/30、压力90工资180；预览刷新、配额失败回滚、陈旧页与竖屏',async({page,context},info)=>{
  await ready(page);await seed(page,29,90);await page.getByRole('button',{name:'地图',exact:true}).click();await page.getByRole('button',{name:'河畔风车广场',exact:true}).click();await expect(page.getByRole('button',{name:'选择速写摊'})).toBeDisabled();await page.getByText('地点详情',{exact:true}).click();await expect(page.getByText('绘画熟练度需要 30，当前 29。')).toBeVisible()
  await seed(page,30,90);await openWork(page,'河畔风车广场','速写摊');await page.getByRole('button',{name:'结束工作，查看结算预览'}).click();await page.reload();await page.getByRole('button',{name:'继续未结算工作',exact:true}).click();await expect(page.getByText('金币：3000 → 3180（工资 +180）')).toBeVisible();await expect(page.getByText('压力：90 → 95（实际 +5）')).toBeVisible()
  await page.setViewportSize({width:844,height:390});await page.locator('.settlement').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('07-work-preview-landscape.png')});await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeDisabled();await page.setViewportSize({width:1440,height:900})
  const old=await context.newPage();await continueGame(old);await old.getByRole('button',{name:'继续未结算工作',exact:true}).click();await expect(old.getByRole('button',{name:'确认结算 · 消耗 1 行动点'})).toBeEnabled()
  const before=await snapshot(page);await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='facts'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})
  await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await snapshot(page)).toEqual(before)
  await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('工作已保存');await old.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(old.getByRole('alert')).toContainText('另一页面');await old.close()
  const done=await snapshot(page);expect(done.run.money).toBe(3180);expect(done.run.daughter.stress).toBe(95);expect(done.run.actionPoints).toBe(5);expect(done.facts).toHaveLength(1)
})

test('工作放弃不发工资不扣AP，关页恢复不会重演；70压力基础工资160',async({page,context})=>{
  await ready(page);await seed(page,0,70);await openWork(page,'米莉斯大集市','摊位帮工');await page.getByRole('button',{name:'结束工作，查看结算预览'}).click();await expect(page.getByText('金币：3000 → 3160（工资 +160）')).toBeVisible()
  await page.getByRole('button',{name:'放弃本次工作'}).click();await page.getByRole('button',{name:'确认放弃，不保存'}).click();await expect(page.getByRole('status')).toContainText('已放弃本次工作')
  const state=await snapshot(page);expect(state.run.money).toBe(3000);expect(state.run.actionPoints).toBe(6);expect(state.run.daughter.stress).toBe(70);expect(state.drafts).toHaveLength(0);expect(state.facts).toHaveLength(0)
  await page.close();const reopened=await context.newPage();await continueGame(reopened);await expect(reopened.getByTestId('money')).toHaveText('金币 3000');await expect(reopened.getByRole('button',{name:'与女儿交流',exact:true})).toBeVisible();await reopened.close()
})

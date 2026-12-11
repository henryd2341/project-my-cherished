import { openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import type { RunState } from '../../src/domain/state'
import type { PortableSave } from '../../src/domain/save'
import { interruptSecondCourse } from '../fixtures/interrupt-course'

const plans = [
  ['painting','painting','painting'], ['law','rest','magic'], [],
  ['sword','sword','sword'], ['law','law','law'], ['rest','rest','rest'],
]
const events = [
  ['皇家学院','她把工具袋挪开了一点','坐下来陪她讲解'],
  ['皇家学院','先把话说在前面','共同确认：双方自愿即可交换'],
  ['皇家学院','只给谁看','约在学院，只给两人看'],
  ['河畔风车广场','一本薄书，一本厚书','遵守原约定，让哈德森按时回家'],
  ['皇家学院','不用每次都转满一圈','兑现约定，调成缓慢稳定'],
  ['皇家学院','下次还找不找你','谈妥友好停止，不再一起办'],
]
async function state(page:Page):Promise<RunState>{
  return page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((yes,no)=>{const req=indexedDB.open('cherished-game');req.onsuccess=()=>yes(req.result);req.onerror=()=>no(req.error)})
    try { return await new Promise<RunState>((yes,no)=>{const req=db.transaction('runs').objectStore('runs').get(sessionStorage.getItem('cherished-run')!);req.onsuccess=()=>yes(req.result);req.onerror=()=>no(req.error)}) }
    finally {db.close()}
  })
}

test('21：最低收入无 AI，六个月完整路线、三处读档与半年备份',async({page,context,browser},info)=>{
  test.setTimeout(180_000)
  const outside:string[]=[], errors:string[]=[]
  await context.route(/^https?:\/\//, route=>{
    const url=new URL(route.request().url())
    if(url.origin===new URL(info.project.use.baseURL!).origin)return route.continue()
    outside.push(url.origin);return route.abort()
  })
  page.on('pageerror',e=>errors.push(e.message))
  const btn=(name:string|RegExp)=>page.getByRole('button',{name,exact:typeof name==='string'})
  const click=(name:string|RegExp)=>btn(name).click()
  const close=()=>page.keyboard.press('Escape')
  const status=(s:string)=>expect(page.getByRole('status')).toContainText(s)
  const place=async(s:string)=>{
    await click('地图');await click(s)
    await expect(page.getByRole('region',{name:s+'主场景',exact:true})).toBeVisible()
  }
  const daily=async(s:string,action:string)=>{await place(s);await click(action+' · 1 行动点');await status('行动点');await click('返回场景')}
  const download=async(file:string)=>{
    const pending=page.waitForEvent('download');await click('导出完整备份')
    await (await pending).saveAs(info.outputPath(file));return readFile(info.outputPath(file))
  }
  const fork=async(name:string,file?:string)=>{
    const before=await state(page)
    await close();await click('存档与备份');await page.getByLabel('检查点名称').fill(name)
    await click('保存当前检查点');await status('检查点已保存')
    if(file)await download(file)
    await page.reload();await click('存档与备份');await click('读档为新进度 · '+name);await status('独立新进度');await close()
    const loaded=await state(page)
    expect(loaded.runId).not.toBe(before.runId)
    expect(loaded).toMatchObject({money:before.money,actionPoints:before.actionPoints,monthPlan:before.monthPlan,daughter:before.daughter,chains:before.chains})
  }
  const settle=async(kind:string,cost:number)=>{
    await click('结束'+kind+'，查看结算预览');await confirm(kind,cost)
  }
  const confirm=async(kind:string,cost:number)=>{
    await click('确认结算 · 消耗 '+cost+' 行动点');await status(kind+'已保存');await close()
  }
  const dress=async(name:string)=>{
    await place('河畔风车广场');await click('服装店');await click(name+' 300 币');await click('购买 · 300 币');await status('尚未穿上');await close()
    await click('背包'); await page.getByRole('tab', { name: '衣橱', exact: true }).click();await click(name+' 已拥有');await click('穿上这件');await status('穿戴已保存');await close()
  }
  await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林')
  await page.getByLabel('家长职业').selectOption('porter');await createAndEnterMonth(page)
  await expect(page.getByTestId('money')).toHaveText('金币 3000')
  await page.locator('footer img.avatar').evaluate((img:HTMLImageElement)=>img.decode())
  const ledger:{month:number;opening:number;slots:string[];tuition:number;purchases:number;wages:number;closing:number;spentAP:number;stress:number}[]=[]
  for(const [m,slots] of plans.entries()){
    const start=await state(page)
    expect(start).toMatchObject({monthIndex:m,actionPoints:6,phase:'month_setup',money:m?ledger[m-1]!.closing+1000:3000})
    if(!m)await click('本月安排')
    await page.getByLabel('教育方针').selectOption('considerate');await click('确认本月方针')
    const tuition=slots.filter(s=>s!=='rest').length*100
    if(!slots.length)await click('本月逃课')
    else {
      for(const [i,s] of slots.entries())await page.getByRole('combobox',{name:'第 '+(i+1)+' 位',exact:true}).selectOption(s)
      if(!m)await interruptSecondCourse(page)
      await click('确认安排 · '+tuition+' 币')
      if(!m){
        await expect(page.getByRole('alert')).toContainText('浏览器存储空间不足')
        await fork('首月第一课后','21-course.json');await click('本月安排')
      }
    }
    await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await close()
    expect((await state(page)).money).toBe(start.money-tuition)
    if(!m){
      expect((await state(page)).money).toBe(2700)
      await dress('莓果短袖裙');await place('米莉斯大集市')
      for(const [name,price] of [['糖果',50],['花草茶',100]] as const){
        await click('商店');await page.getByRole('radio',{name,exact:true}).check()
        await click('确认购买'+name+' · '+price+' 币');await status(name+'数量 0 → 1');await close()
        await click('背包');await click('使用'+name);await status(name+'数量 1 → 0');await close()
      }
      await place('家');await click('与女儿交流');await click('聊聊今天 · 预占 1 点')
      await expect(btn('结束交流，查看结算预览')).toBeEnabled();await fork('交流尚未结束')
      await click('继续未结算交流');await click('结束交流，查看结算预览')
      await expect(btn('确认结算 · 消耗 1 行动点')).toBeEnabled();await fork('亲子交流预览','21-preview.json')
      await click('继续未结算交流');await expect(page.locator('.settlement')).toContainText('50 → 51')
      await confirm('交流',1);expect((await state(page)).daughter.parentBond).toBe(51)
    }
    if(m===1)await dress('鼠尾草围裙裙')
    if(m<3){
      for(const [p,title,choice] of events.slice(m*2,m*2+2)){
        await place(p!);await click('查看事件 · '+title);await click('开始事件 · 预占 1 点');await click(choice!);await settle('事件',1)
      }
      await place('郊外米莉斯河岸');await click('选择河岸探索');await click('开始河岸探索 · 预占 2 点')
      await click(['仔细观察 · 感知 +1','帮忙拾回 · 善恶 +1、压力 +2','引水送回河中 · 善恶 +1、压力 +2'][m]!)
      await settle('探索',2);expect((await state(page)).explorationCursor).toBe((m+1)%3)
    }
    const beforeJobs=(await state(page)).money
    if(m===5){
      // All six months of living costs, classes and both outfits have already been paid without a job.
      expect(beforeJobs).toBe(6150)
      for(const [p,job] of [['河畔风车广场','速写摊'],['米莉斯大集市','摊位帮工'],['皇家学院','书架整理']] as const){
        await place(p);await click('选择'+job);await click('开始'+job+' · 预占 1 点');await settle('工作',1)
      }
    }
    const drills=[['皇家学院','自习'],['皇家学院','运动'],['河畔风车广场','观察人群'],['家','自由休息']] as const
    const remaining=(await state(page)).actionPoints
    for(let n=0;n<remaining;n++){const [p,a]=drills[(m+n)%4]!;await daily(p,a)}
    const end=await state(page)
    expect(end.actionPoints).toBe(0)
    const wages=end.money-beforeJobs,purchases=[450,300,0,0,0,0][m]!
    expect(wages).toBe(m===5?700:0)
    expect(end.money).toBe(start.money-tuition-purchases+wages)
    ledger.push({month:m+1,opening:start.money,slots,tuition,purchases,wages,closing:end.money,spentAP:6,stress:end.daughter.stress})
    await click('结束本月');await click('确认结束本月')
    await expect(m===5?page.getByRole('heading',{name:'事件进展与未解决事项'}):btn('确认本月方针')).toBeVisible()
  }
  const final=await state(page)
  for(const [label,value] of [['金币',final.money],['体魄',final.daughter.abilities.physique],['感知',final.daughter.abilities.perception],['亲子感情',final.daughter.parentBond]] as const){
    const dd=page.locator('.monthly dt').filter({hasText:label}).locator('xpath=following-sibling::dd[1]')
    await expect(dd).toHaveText(new RegExp('^'+value+'(?:$| ·)'))
  }
  for(const chain of Object.values(final.chains)){expect(chain.status).toBe('completed');expect(chain.submitted.map(n=>n.monthIndex)).toEqual([0,1,2])}
  await expect(page.getByText(/《交换角的规矩》：阶段结束/)).toBeVisible()
  await page.getByRole('heading',{name:'事件进展与未解决事项'}).scrollIntoViewIfNeeded()
  await page.screenshot({path:info.outputPath('21-review.png')})
  await close();await click('存档与备份');const bytes=await download('21-review.json')
  const saved:PortableSave=JSON.parse(bytes.toString())
  expect(saved.run).toEqual(final)
  const links=(s:PortableSave)=>s.facts.map(f=>{
    const h=s.history.find(h=>h.recordId===f.sourceRecordId)
    if(h?.kind!=='interaction')throw new Error('Missing source transcript for '+f.id)
    expect(h.factIds).toContain(f.id)
    for(const id of f.sourceMessageIds)expect(h.messages.map(m=>m.id)).toContain(id)
    return [f.id,h.recordId,...f.sourceMessageIds]
  })
  const originalLinks=links(saved)
  await page.getByLabel('选择存档 JSON').setInputFiles({name:'review.json',mimeType:'application/json',buffer:bytes})
  await click('确认导入为新进度');await status('备份已导入');await close();await page.reload();await click('半年回顾')
  const imported=await state(page)
  expect(imported.runId).not.toBe(final.runId)
  expect(imported).toMatchObject({phase:'review',money:final.money,daughter:final.daughter,relationships:final.relationships,chains:final.chains})
  await expect(btn('确认结束本月')).toHaveCount(0)
  await close();await click('存档与备份')
  const restored:PortableSave=JSON.parse((await download('21-restored.json')).toString())
  expect(links(restored)).toEqual(originalLinks)
  expect(restored.history.map(h=>h.recordId)).toEqual(saved.history.map(h=>h.recordId))
  expect(errors).toEqual([]);expect(outside).toEqual([])
  await writeFile(info.outputPath('21-ledger.json'),JSON.stringify({browser:browser.version(),ledger,history:saved.history.length,facts:saved.facts.length},null,2))
})

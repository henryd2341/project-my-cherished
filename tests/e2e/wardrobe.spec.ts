import { visit, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test,expect,type Page } from '@playwright/test'
import { introductions } from '../../src/content/introductions'
async function start(page:Page){await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page);await expect(page.getByTestId('money')).toHaveText('金币 3000')}
async function snapshot(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)})
  const tx=db.transaction(['runs','garments'],'readonly')
  const all=(name:string)=>new Promise<any[]>(resolve=>{const r=tx.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)})
  const [runs,garments]=await Promise.all([all('runs'),all('garments')]);db.close();return {run:runs[0],garments}
})}

test('成衣预览、购买、独立穿戴、表情节点隔离与刷新恢复',async({page},info)=>{
  await start(page);const first=await snapshot(page)
  const rail=page.getByRole('navigation',{name:'游戏指令'})
  await expect(rail.getByRole('button',{name:/衣橱|初识/})).toHaveCount(0)
  await expect(rail.getByRole('button',{name:'背包',exact:true})).toHaveCount(1)
  await expect(page.locator('.scene .daughter')).toBeVisible()
  await page.screenshot({path:info.outputPath('home.png')})
  await rail.getByRole('button',{name:'背包',exact:true}).click()
  await expect(page.getByRole('tab',{name:'随身物品'})).toHaveAttribute('aria-selected','true')
  await expect(page.getByText('背包里还没有日用品')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(rail.getByRole('button',{name:'背包',exact:true})).toBeFocused()
  await rail.getByRole('button',{name:'经历档案'}).click()
  const directory=page.getByRole('navigation',{name:'选择经历'}).getByRole('button',{name:/初识/})
  await expect(directory).toHaveCount(3)
  for (const record of introductions(first.run.runId, first.run.profile.daughterName)) {
    if (record.kind !== 'origin') throw new Error('初识记录类型不符')
    await directory.filter({hasText:record.title}).click(); await expect(page.locator('.record-text')).toHaveText(record.text)
  }
  await page.keyboard.press('Escape')
  await visit(page,'河畔风车广场');const shop=page.locator('footer').getByRole('button',{name:'服装店',exact:true})
  await shop.press('Enter')
  const panel=page.getByRole('dialog',{name:'服装店',exact:true}),stock=panel.getByRole('tab',{name:'现货成衣'}),figure=panel.getByRole('tabpanel',{name:'现货成衣'}).locator('.daughter-figure')
  await expect(stock).toHaveAttribute('aria-selected','true');await expect(panel).toContainText('持有 3000 币')
  await stock.press('ArrowRight');await expect(panel.getByLabel('想做怎样的裙子？')).toBeVisible()
  await panel.getByLabel('想做怎样的裙子？').fill('淡蓝色短袖');await stock.click()
  await page.screenshot({path:info.outputPath('boutique.png')})
  await page.setViewportSize({width:844,height:390});await expect(panel.getByRole('button',{name:'购买 · 300 币'})).toBeInViewport({ratio:1})
  await page.screenshot({path:info.outputPath('boutique-landscape.png')})
  await page.setViewportSize({width:1440,height:900});await panel.getByRole('tab',{name:'定制连衣裙'}).click()
  await expect(panel.getByLabel('想做怎样的裙子？')).toHaveValue('淡蓝色短袖')
  await stock.click();expect(await snapshot(page)).toEqual(first)
  await expect(figure).toHaveAttribute('aria-label',/莓果短袖裙/)
  const canvas=figure.locator('canvas')
  const outfitPixels=()=>canvas.evaluate(c=>Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(0,68,128,188).data))
  const before=await outfitPixels()
  await page.getByLabel('预览表情').selectOption('calm')
  await expect(figure).toHaveAttribute('aria-label',/安静/)
  expect(await outfitPixels()).toEqual(before)
  await figure.screenshot({path:info.outputPath('03-berry-calm.png')})
  expect((await snapshot(page)).run.equippedGarmentId).toBe('initial-dress')
  await page.getByRole('button',{name:'购买 · 300 币',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('尚未穿上')
  await expect(page.getByTestId('money')).toHaveText('金币 2700')
  await expect(page.getByRole('button',{name:'已经拥有',exact:true})).toBeDisabled()
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'背包',exact:true}).click(); await page.getByRole('tab',{name:'衣橱',exact:true}).click()
  await page.getByRole('button',{name:'莓果短袖裙 已拥有'}).click()
  await page.screenshot({path:info.outputPath('backpack-wardrobe.png')})
  await page.setViewportSize({width:844,height:390})
  await expect(page.getByRole('button',{name:'穿上这件',exact:true})).toBeInViewport({ratio:1})
  await page.screenshot({path:info.outputPath('backpack-landscape.png')})
  await page.getByRole('button',{name:'穿上这件',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('穿戴已保存')
  await page.keyboard.press('Escape');await page.reload()
  await expect(page.locator('.daughter')).toHaveAttribute('aria-label',/莓果短袖裙/)
  const saved=await snapshot(page)
  expect(saved.run.daughter).toEqual(first.run.daughter);expect(saved.run.actionPoints).toBe(first.run.actionPoints)
  expect(saved.garments).toHaveLength(2);expect(saved.garments.find(g=>g.garmentId==='berry-dress').design.parts.skirt.indices.length).toBeGreaterThan(1)
  await page.setViewportSize({width:844,height:390})
  await page.screenshot({path:info.outputPath('03-home-landscape.png')})
  await page.getByRole('button',{name:'设置',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape')
})

test('保存失败不扣款；余额、未结算与竖屏门禁不取得成衣',async({page})=>{
  await start(page)
  await visit(page,'河畔风车广场');await page.getByRole('button',{name:'服装店',exact:true}).click()
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(...args){if(this.name==='commands')throw new DOMException('测试保存失败','QuotaExceededError');return original.apply(this,args)}
    ;(window as unknown as {restoreAdd:()=>void}).restoreAdd=()=>{IDBObjectStore.prototype.add=original}
  })
  await page.getByRole('button',{name:'购买 · 300 币'}).click()
  await expect(page.getByRole('alert')).toContainText('浏览器存储空间不足。旧进度未改变')
  expect((await snapshot(page)).run.money).toBe(3000);expect((await snapshot(page)).garments).toHaveLength(1)
  await page.evaluate(()=>(window as unknown as {restoreAdd:()=>void}).restoreAdd())
  await page.getByRole('button',{name:'购买 · 300 币'}).click();await expect(page.getByRole('status')).toContainText('购买已保存')
  await page.getByRole('button',{name:'鼠尾草围裙裙 300 币'}).click()
  await page.setViewportSize({width:390,height:844})
  await expect(page.getByRole('button',{name:'购买 · 300 币'})).toBeDisabled()
  await page.setViewportSize({width:1440,height:900})
  await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)})
    const tx=db.transaction('runs','readwrite'),store=tx.objectStore('runs'),request=store.getAll()
    request.onsuccess=()=>{store.put({...request.result[0],money:299,revision:request.result[0].revision+1})}
    await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve()});db.close()
  })
  await page.getByRole('button',{name:'重新读取货架'}).click()
  await page.getByRole('button',{name:'购买 · 300 币'}).click();await expect(page.getByRole('alert')).toContainText('金币不足')
  expect((await snapshot(page)).garments).toHaveLength(2)
})

test('成衣身份与来源设计 ID 不同时仍可选择穿戴',async({page})=>{
  await start(page)
  await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)})
    const tx=db.transaction(['runs','garments'],'readwrite'),runs=tx.objectStore('runs'),garments=tx.objectStore('garments'),request=runs.getAll()
    request.onsuccess=()=>{
      const run=request.result[0],get=garments.get([run.runId,'initial-dress'])
      get.onsuccess=()=>{garments.add({...get.result,garmentId:'restored-garment',design:{...get.result.design,name:'测试独立成衣'}});runs.put({...run,revision:run.revision+1,ownedGarments:[...run.ownedGarments,'restored-garment']})}
    }
    await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve()});db.close()
  })
  await page.getByRole('button',{name:'背包',exact:true}).click(); await page.getByRole('tab',{name:'衣橱',exact:true}).click()
  await page.getByRole('button',{name:'测试独立成衣 已拥有'}).click()
  await page.getByRole('button',{name:'穿上这件',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('穿戴已保存')
  expect((await snapshot(page)).run.equippedGarmentId).toBe('restored-garment')
})

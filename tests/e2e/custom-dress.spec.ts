import { visit, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { cloudDress } from '../fixtures/custom-dress'
import { protocolEvents, sseText } from '../fixtures/ai-streams'

async function prepareDress(page: Page) {
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await createAndEnterMonth(page); await click('设置'); await page.getByText('模型与连接设置', { exact: true }).click()
  await page.getByLabel('启用 AI', { exact: true }).check(); await page.getByRole('combobox', { name: '协议', exact: true }).selectOption('responses')
  await page.getByLabel('完整请求地址').fill('https://dress-fixture.invalid/generate'); await page.getByLabel('模型 ID', { exact: true }).fill('fixture-model')
  await page.getByLabel('API 密钥', { exact: true }).fill('fixture-secret'); await click('保存模型设置')
  await expect(page.getByRole('status')).toContainText('没有发送请求'); await page.keyboard.press('Escape')
  return click
}

test('广场定制 → 预览 → 接受后刷新 → 500 币购买 → 衣橱换穿', async ({ page }, info) => {
  let calls = 0
  await page.route('https://dress-fixture.invalid/**', async route => {
    calls++
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses').map(e => e.type === 'response.output_text.delta' ? { ...e, delta: ['试穿稿：','```json',JSON.stringify(cloudDress),'```'].join('\n') } : e)) })
  })
  const click = await prepareDress(page)
  await click('地图'); await click('河畔风车广场'); await click('服装店'); await page.getByRole('tab', { name:'定制连衣裙',exact:true }).click()
  await page.getByLabel('想做怎样的裙子？').fill('雾青方领，裙摆有一道深蓝折片'); await click('生成设计预览')
  const candidate = page.getByRole('region', { name: '候选设计' })
  await expect(candidate.getByRole('img')).toHaveAttribute('aria-label', /云沿短裙/)
  await candidate.screenshot({ path: info.outputPath('19-candidate.png') })
  await click('接受设计，不购买'); await expect(page.getByText('设计已保存，还未购买。')).toBeVisible()
  await page.reload(); await visit(page,'河畔风车广场'); await click('服装店'); await page.getByRole('tab', { name:'定制连衣裙',exact:true }).click()
  await expect(page.getByTestId('money')).toHaveText('金币 3000'); expect(calls).toBe(1)
  await click('购买这版成衣 · 500 币'); await expect(page.getByTestId('money')).toHaveText('金币 2500')
  await page.keyboard.press('Escape'); await click('背包'); await page.getByRole('tab', { name: '衣橱', exact: true }).click(); await click('云沿短裙 已拥有'); await click('穿上这件')
  await expect(page.getByRole('status')).toContainText('穿戴已保存'); await page.keyboard.press('Escape'); await page.reload()
  await expect(page.locator('.daughter')).toHaveAttribute('aria-label', /云沿短裙/)
  await page.setViewportSize({ width: 844, height: 390 }); await page.screenshot({ path: info.outputPath('19-worn.png') }); expect(calls).toBe(1)
})
test('服装配置损坏时说明实际原因，不回退或发出请求', async ({ page }) => {
  let calls = 0
  await page.route('https://dress-fixture.invalid/**', route => { calls++; return route.abort() })
  await openNewGame(page); await page.getByLabel('家长姓名', { exact: true }).fill('林')
  await createAndEnterMonth(page)
  await page.evaluate(async () => {
    const { loadAiSettings } = await import('/src/persistence/ai-settings.ts' as string)
    await loadAiSettings()
    const db = await new Promise<IDBDatabase>(resolve => { const req = indexedDB.open('cherished-settings'); req.onsuccess = () => resolve(req.result) })
    const tx = db.transaction('settings', 'readwrite')
    const config = { protocol: 'responses', endpointUrl: 'https://dress-fixture.invalid/generate', model: 'fixture', apiKey: 'fixture-secret' }
    tx.objectStore('settings').put({ revision: 1, settings: { enabled: true, dialogue: config, settlement: { mode: 'inherit' }, clothing: { mode: 'custom', config: { ...config, model: '' } } } }, 'ai')
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve() }); db.close()
  })
  await visit(page,'河畔风车广场');await page.getByRole('button', { name: '服装店', exact: true }).click(); await page.getByRole('tab', { name:'定制连衣裙',exact:true }).click()
  await page.getByLabel('想做怎样的裙子？').fill('雾青短裙')
  await expect(page.getByRole('alert')).toContainText('请完整填写模型 ID')
  await expect(page.getByRole('button', { name: '生成设计预览' })).toBeDisabled(); expect(calls).toBe(0)
})
test('衣橱复制改款：点袖、键盘双侧与领型、接缝拒绝、前后像素及独立购买', async ({ page }, info) => {
  test.setTimeout(90000)
  const click = await prepareDress(page)
  let calls = 0, baseRevision = 1, designId = '', replacements: Record<string, unknown> = {}
  await page.route('https://dress-fixture.invalid/**', async route => {
    calls++
    expect(route.request().postData()).toContain('selectedPartIds')
    const text = JSON.stringify({ designId, baseRevision, replacements })
    await route.fulfill({ contentType: 'text/event-stream', body: sseText(protocolEvents('responses').map(e => e.type === 'response.output_text.delta' ? { ...e, delta: text } : e)) })
  })
  await click('背包'); await page.getByRole('tab', { name: '衣橱', exact: true }).click(); await click('复制这件成衣改款')
  await expect(page.getByRole('dialog',{name:'服装店'}).getByRole('tab',{name:'定制连衣裙'})).toHaveAttribute('aria-selected','true')
  const accepted = page.getByRole('region', { name: '已接受的设计' }), compare = page.getByRole('region', { name: '改款前后比较' })
  const selector = page.getByLabel('我的设计')
  await expect(selector.locator('option:checked')).toContainText('改款 · v1'); designId = await selector.inputValue()
  const before = accepted.locator('canvas').first()
  await before.scrollIntoViewIfNeeded()
  const hit = await before.evaluate(node=>{
    const r=node.getBoundingClientRect(),s=Math.min(r.width/128,r.height/256)
    return {x:r.left+(r.width-s*128)/2+s*44.5,y:r.top+(r.height-s*256)/2+s*80.5}
  })
  await page.mouse.click(hit.x,hit.y)
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  await expect(button('画面左袖')).toHaveAttribute('aria-pressed','true')
  const submit = async (parts: Record<string,unknown>, text:string) => { replacements=parts; await page.getByLabel('局部修改要求').fill(text); await click('生成局部修改预览') }
  const patch=(x:number,w:number,h:number,y=72)=>({x,y,legend:{o:[81,134,128,255]},rows:Array(h).fill('o'.repeat(w))})
  const left=patch(40,10,19),right=patch(79,11,19)
  const differences = async (bounds: number[][]) => {
    const result = await compare.evaluate(async (region, regions) => {
      const frames = [...region.querySelectorAll('canvas')].map(c=>c.getContext('2d')!.getImageData(0,0,128,256).data)
      let changed=0,outside=0
      for(let i=0;i<frames[0]!.length;i+=4) {
        if([0,1,2,3].every(k=>frames[0]![i+k]===frames[1]![i+k])) continue
        changed++; const x=(i/4)%128,y=Math.floor(i/4/128)
        if(!regions.some(([l,t,r,b])=>x>=l! && x<=r! && y>=t! && y<=b!)) outside++
      }
      return { changed,outside }
    },bounds)
    expect(result.changed).toBeGreaterThan(12); expect(result.outside).toBe(0)
  }
  await submit({leftSleeve:patch(40,6,7)},'缩短左袖，先检查接缝')
  await expect(page.getByRole('alert')).toContainText('画面左袖：接缝不连续'); await expect(page.getByRole('alert')).toContainText('扩大选择')
  await submit({leftSleeve:left},'把左袖缩成短袖'); await expect(compare).toBeVisible()
  await differences([[18,68,53,134]]); await click('放弃修改')
  await button('画面右袖').focus(); await page.keyboard.press('Space'); await expect(button('画面右袖')).toHaveAttribute('aria-pressed','true')
  await submit({leftSleeve:left,rightSleeve:right},'把两袖都改短'); await expect(compare).toBeVisible()
  await differences([[18,68,53,134],[77,68,110,134]])
  await compare.screenshot({path:info.outputPath('20-sleeves.png')})
  await click('应用改款，不购买'); await expect(selector.locator('option:checked')).toContainText('v2'); baseRevision=2
  await click('画面左袖'); await click('画面右袖'); await click('领口')
  await submit({collar:cloudDress.parts.collar},'把领口改成方领'); await expect(compare).toBeVisible()
  await differences([[47,65,83,85]])
  await page.setViewportSize({width:844,height:390}); await compare.screenshot({path:info.outputPath('20-collar.png')})
  await page.reload(); await visit(page,'河畔风车广场'); await click('服装店'); await page.getByRole('tab',{name:'定制连衣裙',exact:true}).click()
  await expect(selector.locator('option:checked')).toContainText('v2'); await expect(compare).toHaveCount(0); expect(calls).toBe(4)
  await click('购买这版成衣 · 500 币'); await expect(page.getByTestId('money')).toHaveText('金币 2500')
  await page.keyboard.press('Escape'); await click('背包'); await page.getByRole('tab', { name: '衣橱', exact: true }).click()
  await expect(page.getByRole('button',{name:/正在穿着/})).not.toContainText('改款')
  await page.getByRole('button',{name:/改款 · v2.*已拥有/}).click(); await click('穿上这件')
  await expect(page.getByRole('status')).toContainText('穿戴已保存')
})
test('离线粘贴 Markdown：非法输入无候选，取消不入库，确认仅保存设计',async({page})=>{
  await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await createAndEnterMonth(page); await visit(page,'河畔风车广场');await click('服装店');await page.getByRole('tab',{name:'定制连衣裙'}).click()
  await page.getByText('已有 AI 输出？粘贴 JSON 试穿').click()
  const input=page.getByLabel('服装 JSON 或 Markdown 代码块'),candidate=page.getByRole('region',{name:'候选设计'})
  await input.fill('```json\n{');await click('本地试穿');await expect(page.getByRole('alert')).toContainText('完整');await expect(candidate).toHaveCount(0)
  await input.fill('```json\n'+JSON.stringify(cloudDress)+'\n```');await click('本地试穿');await expect(candidate.locator('canvas')).toBeVisible()
  const counts=()=>page.evaluate(async()=>{
    const {gameDB}=await import('/src/persistence/repository.ts' as string);const db=await gameDB()
    return Promise.all([db.count('designs'),db.count('garments')])
  })
  expect(await counts()).toEqual([0,1]);await click('放弃候选');expect(await counts()).toEqual([0,1])
  await click('本地试穿');await click('接受设计，不购买');await expect(page.getByText('设计已保存，还未购买。')).toBeVisible()
  expect(await counts()).toEqual([1,1]);await expect(page.getByTestId('money')).toHaveText('金币 3000')
  const downloading=page.waitForEvent('download');await click('导出设计 JSON')
  const file=await downloading,text=await readFile((await file.path())!,'utf8'),design=JSON.parse(text)
  expect(design.revision).toBe(1);expect(design.poseVersion).toBe('maeve-128x256-v1')
  expect(design.parts.skirt.indices.length).toBe(design.parts.skirt.width*design.parts.skirt.height)
  await input.fill(text);await click('本地试穿');await expect(candidate.locator('canvas')).toBeVisible();expect(await counts()).toEqual([1,1])
  await click('接受设计，不购买');await expect.poll(counts).toEqual([2,1])
  expect(await page.getByLabel('我的设计').inputValue()).not.toBe(design.id)
})

import { closeGuide, continueGame, openNewGame, createAndEnterMonth } from '../fixtures/visit'
import { test, expect, type Page } from '@playwright/test'
import { interruptSecondCourse } from '../fixtures/interrupt-course'
import { readFile } from 'node:fs/promises'
async function create(page:Page){await openNewGame(page);await page.getByLabel('家长姓名',{exact:true}).fill('林');await createAndEnterMonth(page);await expect(page.getByTestId('money')).toHaveText('金币 3000')}
async function open(page:Page){await page.getByRole('button',{name:'存档与备份',exact:true}).click();await expect(page.getByRole('button',{name:'导入 JSON'})).toBeEnabled()}
async function checkpoint(page:Page,name:string){await page.getByLabel('检查点名称').fill(name);await page.getByRole('button',{name:'保存当前检查点'}).click();await expect(page.getByRole('status')).toHaveText('检查点已保存。')}
async function download(page:Page){const pending=page.waitForEvent('download');await page.getByRole('button',{name:'导出完整备份'}).click();const dl=await pending;expect(dl.suggestedFilename()).toBe('my-cherished-save-v1.json');return readFile((await dl.path())!)}
async function upload(page:Page,buffer:Buffer){await page.getByLabel('选择存档 JSON').setInputFiles({name:'backup.json',mimeType:'application/json',buffer})}
async function read(page:Page){return page.evaluate(async()=>{const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('cherished-game');r.onsuccess=()=>resolve(r.result)}),names=['runs','history','facts','drafts','commands','checkpoints'],tx=db.transaction(names,'readonly'),rows=await Promise.all(names.map(n=>new Promise<any[]>(resolve=>{const r=tx.objectStore(n).getAll();r.onsuccess=()=>resolve(r.result)})));db.close();return {runs:rows[0]!,history:rows[1]!,facts:rows[2]!,drafts:rows[3]!,commands:rows[4]!,checkpoints:rows[5]!,selected:sessionStorage.getItem('cherished-run')}})}
async function month(page:Page){await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('considerate');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await page.keyboard.press('Escape')}

test('红叉需要二次确认；删除非当前、当前和最后一份存档',async({page},info)=>{
  await create(page); await open(page); await checkpoint(page,'分支起点')
  const original=(await read(page)).selected!
  await page.getByRole('button',{name:'读档为新进度 · 分支起点'}).click()
  await expect(page.getByRole('status')).toContainText('独立新进度')
  const branch=(await read(page)).selected!
  await checkpoint(page,'留下的检查点')
  const fork=await download(page)
  const cross=(id:string)=>page.getByRole('button',{name:new RegExp('^删除存档：.*'+id.slice(0,8)+'$')})
  const prompt=page.getByRole('alertdialog'),confirm=prompt.getByRole('button',{name:'确认删除'})
  await cross(original).click()
  await expect(prompt.getByRole('button',{name:'保留存档'})).toBeFocused()
  await prompt.getByRole('button',{name:'玩法指南'}).click()
  await expect(page.getByRole('heading',{name:'主题目录'})).toBeVisible()
  await page.keyboard.press('Escape'); await expect(confirm).toBeVisible()
  expect((await read(page)).runs).toHaveLength(2)
  await page.keyboard.press('Escape'); await expect(cross(original)).toBeFocused()
  await page.screenshot({path:info.outputPath('delete-cross.png')})
  await cross(original).click(); await expect(prompt).toContainText(original.slice(0,8))
  await page.screenshot({path:info.outputPath('delete-confirm.png')})
  await confirm.click(); await expect(page.getByRole('status')).toContainText('已删除')
  expect((await read(page)).selected).toBe(branch)
  await expect(page.getByText('留下的检查点',{exact:true})).toBeVisible()
  await upload(page,fork); await page.getByRole('button',{name:'确认导入为新进度'}).click()
  await expect(page.getByRole('status')).toContainText('备份已导入')
  await cross((await read(page)).selected!).click()
  await expect(prompt).toContainText('返回主界面'); await confirm.click()
  await expect(page.getByRole('navigation',{name:'主菜单'})).toBeVisible()
  expect((await read(page)).selected).toBeNull()
  await page.getByRole('button',{name:'继续游戏',exact:true}).click()
  await cross(branch).click(); await confirm.click()
  await expect(page.getByRole('heading',{name:'导入外部备份'})).toBeVisible()
  expect((await read(page)).checkpoints).toHaveLength(0)
  await page.reload(); await page.getByRole('button',{name:'继续游戏',exact:true}).click()
  await expect(page.getByRole('heading',{name:'导入外部备份'})).toBeVisible()
})

test('未结算快照刷新、分支独立、导出预览导入、撤销清理与多标签CAS',async({page,context},info)=>{
  await create(page);await month(page);await page.getByRole('button',{name:'与女儿交流',exact:true}).click();await page.getByRole('button',{name:'聊聊今天 · 预占 1 点'}).click();await page.getByRole('button',{name:'结束交流，查看结算预览'}).click();await page.keyboard.press('Escape');await open(page);await checkpoint(page,'晚饭前')
  const original=await read(page),old=await context.newPage();await continueGame(old);await open(old)
  await page.reload();await open(page);await page.getByRole('button',{name:'读档为新进度 · 晚饭前',exact:true}).click();await expect(page.getByRole('status')).toContainText('独立新进度')
  const branch=await read(page);expect(branch.runs).toHaveLength(2);expect(branch.selected).not.toBe(original.selected)
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'继续未结算交流',exact:true}).click();await expect(page.getByText('亲子感情：50 → 51（实际 +1）')).toBeVisible();await page.getByRole('button',{name:'确认结算 · 消耗 1 行动点'}).click();await expect(page.getByRole('status')).toContainText('交流已保存');await page.keyboard.press('Escape');await open(page)
  const buffer=await download(page);await upload(page,buffer);await expect(page.getByRole('region',{name:'导入预览'})).toBeVisible();expect((await read(page)).runs).toHaveLength(2)
  await page.screenshot({path:info.outputPath('11-import-preview.png')});await page.getByRole('button',{name:'确认导入为新进度'}).click();await expect(page.getByRole('status')).toContainText('备份已导入');expect((await read(page)).runs).toHaveLength(3)
  await page.reload();expect((await read(page)).selected).not.toBe(original.selected)
  // The old tab stays on the original run even after another branch was created.
  await old.keyboard.press('Escape');await old.getByRole('button',{name:'继续未结算交流',exact:true}).click();await old.getByRole('button',{name:'放弃本次交流'}).click();await old.getByRole('button',{name:'确认放弃，不保存'}).click();await old.keyboard.press('Escape');await open(old)
  await expect(old.getByText('这段未结算互动已撤销，读档不会恢复它。')).toBeVisible();await old.getByRole('button',{name:'读档为新进度 · 晚饭前',exact:true}).click();await expect(old.getByRole('status')).toContainText('独立新进度');const cleared=await read(old);expect(cleared.drafts.filter(d=>d.runId===cleared.selected)).toHaveLength(0)
  const stale=await context.newPage();await continueGame(stale);await open(stale)
  await old.keyboard.press('Escape');await old.getByRole('button',{name:'与女儿交流',exact:true}).click();await old.getByRole('button',{name:'聊聊今天 · 预占 1 点'}).click()
  await stale.getByLabel('检查点名称').fill('陈旧标签');await stale.getByRole('button',{name:'保存当前检查点'}).click();await expect(stale.getByRole('alert')).toContainText('另一页面')
  await old.close();await stale.close()
})
test('六个月回顾仍可读回课程游标，不重发收入；横屏小屏可操作',async({page},info)=>{
  await create(page);await page.getByRole('button',{name:'本月安排',exact:true}).click();await page.getByLabel('教育方针').selectOption('curious');await page.getByRole('button',{name:'确认本月方针'}).click();for(let i=1;i<=3;i++)await page.getByRole('combobox',{name:`第 ${i} 位`,exact:true}).selectOption('sword');await interruptSecondCourse(page)
  await page.getByRole('button',{name:'确认安排 · 300 币'}).click();await expect(page.getByRole('alert')).toContainText('浏览器存储空间不足')
  await page.keyboard.press('Escape');await open(page);await checkpoint(page,'第一月课间');await page.keyboard.press('Escape');await page.getByRole('button',{name:'本月安排',exact:true}).click()
  await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible()
  for(let i=0;i<6;i++){await page.keyboard.press('Escape');await page.getByRole('button',{name:'结束本月',exact:true}).click();await page.getByRole('button',{name:'确认结束本月',exact:true}).click();if(i<5){await page.getByLabel('教育方针').selectOption('curious');await page.getByRole('button',{name:'确认本月方针'}).click();await page.getByRole('button',{name:'本月逃课',exact:true}).click()}}
  await expect(page.getByRole('heading',{name:'事件进展与未解决事项'})).toBeVisible();await page.keyboard.press('Escape');await open(page);await page.setViewportSize({width:844,height:390});await page.getByRole('button',{name:'读档为新进度 · 第一月课间',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('11-review-load-landscape.png')});await page.getByRole('button',{name:'读档为新进度 · 第一月课间',exact:true}).click();await expect(page.getByRole('status')).toContainText('独立新进度');await page.keyboard.press('Escape');await page.reload();await expect(page.getByTestId('money')).toHaveText('金币 2700');await page.getByRole('button',{name:'本月安排',exact:true}).click();await expect(page.getByRole('heading',{name:'本月安排已完成'})).toBeVisible();await expect(page.locator('.monthly article h4')).toHaveText([1,2,3].map(i=>`第 1 月 · 第 ${i} 位 · 剑术`));await expect(page.getByTestId('money')).toHaveText('金币 2700')
  const state=await read(page);expect(state.runs.find(r=>r.runId===state.selected).policy).toBe('curious');expect(state.runs.filter(r=>r.phase==='review')).toHaveLength(1)
})
test('坏档拒绝和事务故障无半写；持久存储拒绝仍可备份；全新浏览器可导入头像',async({page,context},info)=>{
  await create(page)
  const image=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=8;canvas.height=8;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#abc';ctx.fillRect(0,0,8,8);return canvas.toDataURL('image/png').split(',')[1]!})
  await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByLabel('更换头像').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.getByRole('button',{name:'保存个人资料'}).click();await expect(page.getByRole('status')).toContainText('个人资料已保存');await page.keyboard.press('Escape');await open(page);const buffer=await download(page),before=await read(page)
  for(const content of ['not json',JSON.stringify({...JSON.parse(buffer.toString()),schemaVersion:99}),JSON.stringify({...JSON.parse(buffer.toString()),apiKey:'do-not-import'})]){await upload(page,Buffer.from(content));await expect(page.getByRole('alert')).toBeVisible();expect(await read(page)).toEqual(before)}
  await upload(page,buffer);await expect(page.getByRole('region',{name:'导入预览'})).toBeVisible()
  await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='garments'){IDBObjectStore.prototype.add=add;throw new DOMException('quota','QuotaExceededError')}return add.apply(this,args)}})
  await page.getByRole('button',{name:'确认导入为新进度'}).click();await expect(page.getByRole('alert')).toContainText('旧进度未改变');expect(await read(page)).toEqual(before)
  await page.getByRole('button',{name:'确认导入为新进度'}).click();await expect(page.getByRole('status')).toContainText('备份已导入')
  await page.evaluate(()=>Object.defineProperty(navigator.storage,'persist',{value:async()=>false}));await page.getByRole('button',{name:'本地存储',exact:true}).click();await page.getByRole('button',{name:'申请持久存储'}).click();await expect(page.getByRole('status')).toContainText('仍可继续游玩');await page.screenshot({path:info.outputPath('11-storage-backup.png')})
  const fresh=await context.browser()!.newContext({baseURL:new URL(page.url()).origin,viewport:{width:1440,height:900}}),other=await fresh.newPage();await other.goto('/');await other.getByRole('button',{name:'继续游戏',exact:true}).click();await upload(other,buffer);await expect(other.getByRole('region',{name:'导入预览'})).toBeVisible();await other.getByRole('button',{name:'确认导入为新进度'}).click();await closeGuide(other);await expect(other.getByTestId('money')).toHaveText('金币 3000');await expect(other.locator('footer img.avatar')).toHaveAttribute('src',/^blob:/);expect((await read(other)).runs).toHaveLength(1);await fresh.close()
})

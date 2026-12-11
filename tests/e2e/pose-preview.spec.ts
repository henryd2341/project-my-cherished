import {openNewGame} from '../fixtures/visit'
import {test,expect} from '@playwright/test'
test('开局与开发预览共用原生像素画布，不请求制作底图',async({page},info)=>{
 const requests:string[]=[];page.on('request',r=>requests.push(r.url()))
 await openNewGame(page)
 const welcome=page.locator('.welcome-portrait canvas')
 await expect(welcome).toBeVisible();await expect(welcome).toHaveAttribute('width','128');await expect(welcome).toHaveAttribute('height','256')
 expect(requests.filter(u=>u.includes('/docs/design/'))).toEqual([])
 expect((await page.request.get('/tests/fixtures/docs/design/references/probe.txt')).status()).toBe(403)
 for(const [view,count] of [['outfits',3],['layers',4],['face',3]] as const){
   await page.goto('/tests/fixtures/wardrobe/pose-preview.html?view='+view)
   await expect(page.locator('figure canvas')).toHaveCount(count)
   if(view==='face')expect(await page.locator('figure canvas').first().evaluate(c=>c.getBoundingClientRect().height/c.parentElement!.getBoundingClientRect().height)).toBeGreaterThan(3)
   await page.screenshot({path:info.outputPath(view+'.png')})
 }
})

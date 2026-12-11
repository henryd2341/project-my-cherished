import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
test('成衣逐像素匹配 Aseprite 输出；同一画布换短袖没有残影，点选遵循透明度',async({page})=>{
 await page.goto('/')
 const refs=await Promise.all(['initial','berry','sage'].map(async s=>(await readFile('tests/fixtures/wardrobe/daughter_v2_'+s+'_dress.png')).toString('base64')))
 const result=await page.evaluate(async refs=>{
   const {renderFigure,partAt}=await import('/src/content/wardrobe/pixelArt.ts' as string)
   const {garmentPresets}=await import('/src/content/wardrobe/presets.ts' as string)
   const canvas=document.createElement('canvas');canvas.width=128;canvas.height=256
   const ctx=canvas.getContext('2d',{willReadFrequently:true})!
   const diffs:number[]=[]
   for(let i=0;i<3;i++){
     const d=garmentPresets[i].design;renderFigure(canvas,d,'happy','garment')
     const pixels=ctx.getImageData(0,0,128,256).data
     const ref=document.createElement('canvas');ref.width=128;ref.height=256;const rc=ref.getContext('2d')!
     const img=new Image();img.src='data:image/png;base64,'+refs[i];await img.decode();rc.drawImage(img,0,0)
     const expected=rc.getImageData(0,0,128,256).data
     diffs.push(pixels.reduce((n,v,i)=>n+Number(v!==expected[i]),0))
   }
   const at=(design:number)=>partAt(garmentPresets[design].design,36,110)??null
   renderFigure(canvas,garmentPresets[0].design,'happy')
   const sleeve=ctx.getImageData(36,110,1,1).data
   renderFigure(canvas,garmentPresets[1].design,'happy')
   const skin=Array.from(ctx.getImageData(36,110,1,1).data)
   renderFigure(canvas,garmentPresets[1].design,'happy','body')
   return {diffs,hits:[at(0),at(1)],exposed:skin[3]===255&&skin.some((v,i)=>v!==sleeve[i])&&skin.every((v,i)=>v===ctx.getImageData(36,110,1,1).data[i])}
 },refs)
 expect(result).toEqual({diffs:[0,0,0],hits:['leftSleeve',null],exposed:true})
})

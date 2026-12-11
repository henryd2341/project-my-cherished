import { expect, it } from 'vitest'
import initial from '../../src/content/wardrobe/initial-dress.json'
import { validateGarment } from '../../src/domain/legacyGarment'
import { garmentPresets } from '../../src/content/wardrobe/presets'

it('初始裙几何符合像素网格、姿势、覆盖及接缝', () => {
  expect(validateGarment(initial).id).toBe('initial-dress')
  expect(garmentPresets.map(p=>p.price)).toEqual([0,300,300])
})
it('拒绝脚本、外链、非法坐标、自交、超预算和透明覆盖', () => {
  for(const change of [
    (v: typeof initial)=>{ Object.assign(v.parts.bodice,{script:'alert(1)'}) },
    (v: typeof initial)=>{v.parts.bodice.shapes[0]!.fill='url(https://example.com)'},
    (v: typeof initial)=>{v.parts.bodice.shapes[0]!.points[0]![0]=NaN},
    (v: typeof initial)=>{v.parts.bodice.shapes[0]!.points=[[220,300],[300,390],[220,390],[300,300]]},
    (v: typeof initial)=>{v.parts.bodice.shapes=Array(513).fill(v.parts.bodice.shapes[0])},
    (v: typeof initial)=>{v.parts.bodice.shapes.forEach(s=>s.opacity=0.9)},
  ]) {const value=structuredClone(initial);change(value);expect(()=>validateGarment(value)).toThrow()}
})
it('容许区域、必盖区域与接缝分别拒绝非法数据；不修改传入数据',()=>{
  const original=structuredClone(initial)
  expect(validateGarment(original)).toEqual(original)
  const outside=structuredClone(initial)
  outside.parts.skirt.shapes.push({points:[[0,0],[2,0],[2,2],[0,2]],fill:'#ffffff',opacity:1})
  expect(()=>validateGarment(outside)).toThrow('容许区域')
  const missing=structuredClone(initial);missing.parts.skirt.shapes=[]
  expect(()=>validateGarment(missing)).toThrow('覆盖不足')
  const seam=structuredClone(initial)
  seam.parts.bodice.shapes=[{points:[[226,302],[326,302],[326,398],[226,398]],fill:'#ffffff',opacity:1}]
  expect(()=>validateGarment(seam)).toThrow('接缝')
  const halfGrid=structuredClone(initial);halfGrid.parts.collar.shapes[0]!.points[0]![0]=219
  expect(()=>validateGarment(halfGrid)).toThrow('坐标网格')
})
it('无袖允许空袖组件，但衣身仍须覆盖肩部接缝',()=>{
  const sleeveless=structuredClone(initial)
  sleeveless.parts.leftSleeve.shapes=[];sleeveless.parts.rightSleeve.shapes=[]
  expect(validateGarment(sleeveless).parts.leftSleeve.shapes).toEqual([])
  sleeveless.parts.bodice.shapes=[{points:[[226,302],[326,302],[326,408],[226,408]],fill:'#ffffff',opacity:1}]
  expect(()=>validateGarment(sleeveless)).toThrow('接缝')
})

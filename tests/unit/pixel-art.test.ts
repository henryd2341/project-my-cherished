import {expect,it} from 'vitest'
import {validateGarment} from '../../src/domain/garment'
import {draftSchema,decodeParts,decodeLayer,readDressBlock} from '../../src/domain/garmentDraft'
import {upgradeSavedGarment} from '../../src/domain/readGarment'
import {garmentPresets} from '../../src/content/wardrobe/presets'
import legacy from '../../src/content/wardrobe/initial-dress.json'
import {cloudDress} from '../fixtures/custom-dress'
import {mergeParts} from '../../src/application/editParts'
it('字符映射到 RGBA 索引；透明、半透明与偏移不丢失',()=>{
 const l=decodeLayer({x:3,y:9,rows:['.o','oo'],legend:{o:[120,74,82,96]}})
 expect(l).toEqual({x:3,y:9,width:2,height:2,palette:[[0,0,0,0],[120,74,82,96]],indices:[0,1,1,1]})
 expect(()=>decodeLayer({x:0,y:0,rows:['oz'],legend:{o:[1,2,3,4]}})).toThrow('未知颜色')
 expect(()=>decodeLayer({x:0,y:0,rows:['.','..'],legend:{}})).toThrow('等宽')
})
it('只接受单个完整 JSON 块；不会把脚本、两个候选或未完成的流当成设计',()=>{
 const fence='```json\n{}\n```'
 expect(readDressBlock('试穿：\n'+fence+'\n完成。')).toEqual({})
 for(const s of [fence+'\n'+fence,fence.slice(0,-3),fence.replace('json','js'),'{"x":'])expect(()=>readDressBlock(s)).toThrow()
})
it('检查尺寸、颜色、保护区域、必盖布料与缝合；无袖是透明的',()=>{
 const {parts,...data}=draftSchema.parse(cloudDress),good=validateGarment({...data,parts:decodeParts(parts),id:'fixture',revision:1})
 expect(good.parts.leftSleeve.indices).toEqual([])
 for(const mutate of [
  (l:typeof good.parts.bodice)=>l.indices.pop(),(l:typeof good.parts.bodice)=>l.indices[0]=999,(l:typeof good.parts.bodice)=>l.palette[0]![3]=1,
  (l:typeof good.parts.bodice)=>l.palette[1]![2]=256,(l:typeof good.parts.bodice)=>l.x=0,(l:typeof good.parts.bodice)=>l.indices.fill(0),
 ]){const d=structuredClone(good);mutate(d.parts.bodice);expect(()=>validateGarment(d)).toThrow()}
 const collar=structuredClone(good.parts.collar);collar.indices[0]=999
 const edit={designId:good.id,baseRevision:1,selected:['collar'] as 'collar'[]}
 expect(()=>mergeParts(good,edit,{designId:good.id,baseRevision:1,replacements:{collar}})).toThrow('领口：颜色索引')
})
it('旧成衣按内容换新版，改过颜色的旧衣不会冒充预设或覆盖原存档',()=>{
 expect(upgradeSavedGarment(legacy)).toEqual(garmentPresets[0]!.design)
 const old=structuredClone(legacy);old.parts.bodice.shapes[0]!.fill='#248845';const pixels=validateGarment(upgradeSavedGarment(old))
 expect(pixels.parts.bodice).not.toEqual(garmentPresets[0]!.design.parts.bodice)
 expect(pixels.parts.skirt).toEqual(garmentPresets[0]!.design.parts.skirt)
 expect(old.poseVersion).toBe('maeve-v2-pose-1')
})

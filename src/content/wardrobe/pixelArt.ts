import { alphaAt, type GarmentDesign, type PixelLayer } from '../../domain/garment'
import {partIds} from './pose'
import base from './canvas/base.json'
import front from './canvas/front.json'
import smile from './canvas/smile.json'
import silent from './canvas/silent.json'
import laugh from './canvas/laugh.json'

export type Expression='happy'|'calm'|'laugh'
export type FigureView='full'|'body'|'garment'|'expression'
const expressions={happy:smile,calm:silent,laugh}
type Raster=Pick<PixelLayer,'x'|'y'|'width'|'height'|'indices'>&{palette:number[][]}
const cached=new WeakMap<Raster,HTMLCanvasElement>()
function paint(ctx:CanvasRenderingContext2D,layer:Raster){
  if(!layer.width)return
  let tile=cached.get(layer)
  if(!tile){
    tile=document.createElement('canvas');tile.width=layer.width;tile.height=layer.height
    const pixels=new ImageData(layer.width,layer.height)
    for(let i=0;i<layer.indices.length;i++)pixels.data.set(layer.palette[layer.indices[i]!]!,i*4)
    tile.getContext('2d')!.putImageData(pixels,0,0);cached.set(layer,tile)
  }
  ctx.drawImage(tile,layer.x,layer.y)
}
export function renderFigure(canvas:HTMLCanvasElement,design:GarmentDesign,expression:Expression='happy',view:FigureView='full'){
  const ctx=canvas.getContext('2d')!
  ctx.clearRect(0,0,canvas.width,canvas.height)
  if(view==='body'||view==='full')paint(ctx,base)
  if(view==='garment'||view==='full')for(const id of partIds)paint(ctx,design.parts[id])
  if(view==='body'||view==='full')paint(ctx,front)
  if(view==='expression'||view==='full')paint(ctx,expressions[expression])
}
export function partAt(design:GarmentDesign,x:number,y:number){
  if(alphaAt(front as PixelLayer,x,y))return
  return [...partIds].reverse().find(id=>alphaAt(design.parts[id],x,y)>0)
}

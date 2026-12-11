import { z } from 'zod'
import clipping, { type MultiPolygon, type Polygon } from 'polygon-clipping'
import { partIds, partNames, pose, type Point } from '../content/wardrobe/legacyPose'
import { AppError } from './errors'

const coordinate = z.number().int().min(0).max(1024).multipleOf(2)
const shape = z.object({ points: z.array(z.tuple([coordinate, coordinate])).min(3).max(2048), fill: z.string().regex(/^#[0-9a-fA-F]{6}$/), opacity: z.number().min(0).max(1) }).strict()
const part = z.object({ shapes: z.array(shape).max(512) }).strict()
export const garmentDesignSchema = z.object({
  id: z.string().min(1).max(100), revision: z.number().int().positive(), poseVersion: z.literal('maeve-v2-pose-1'),
  kind: z.literal('dress'), name: z.string().min(1).max(80), description: z.string().max(2000),
  parts: z.object({ collar: part, leftSleeve: part, rightSleeve: part, bodice: part, skirt: part }).strict(),
}).strict()
export type GarmentDesign = z.infer<typeof garmentDesignSchema>

const cross = (a: Point, b: Point, c: Point) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const onSegment = (a: Point, b: Point, c: Point) => cross(a,b,c) === 0 && c[0] >= Math.min(a[0],b[0]) && c[0] <= Math.max(a[0],b[0]) && c[1] >= Math.min(a[1],b[1]) && c[1] <= Math.max(a[1],b[1])
function simple(points: Point[]) {
  if (new Set(points.map(p=>p.join(','))).size !== points.length) return false
  for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++) {
    if(j===i+1 || i===0&&j===points.length-1) continue
    const a=points[i]!, b=points[(i+1)%points.length]!, c=points[j]!, d=points[(j+1)%points.length]!
    if(cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0 || onSegment(a,b,c)||onSegment(a,b,d)||onSegment(c,d,a)||onSegment(c,d,b))return false
  }
  return ringArea(points)>0
}
function ringArea(points: Point[]) { return Math.abs(points.reduce((sum,[x,y],i)=>{const [xx,yy]=points[(i+1)%points.length]!; return sum+x*yy-xx*y},0))/2 }
function area(polygons: MultiPolygon) { return polygons.reduce((sum, rings)=>sum+ringArea(rings[0]!)-rings.slice(1).reduce((n,ring)=>n+ringArea(ring),0),0) }
function union(polygons: Polygon[]): MultiPolygon { return polygons.length ? clipping.union(polygons[0]!,...polygons.slice(1)) : [] }
const invalid = (message: string): never => { throw new AppError('GARMENT_INVALID', message) }

export function validateGarment(input: unknown): GarmentDesign {
  let bytes: number
  try { bytes = new TextEncoder().encode(JSON.stringify(input)).length } catch { return invalid('衣物数据不能序列化。') }
  if(bytes>2*1024*1024) return invalid('衣物数据超过 2 MiB。')
  const parsed=garmentDesignSchema.safeParse(input)
  if(!parsed.success)return invalid(`衣物格式、坐标网格或姿势版本无效：${parsed.error.issues[0]?.path.join('.') ?? '根节点'}。`)
  const design=parsed.data, shapes=partIds.flatMap(id=>design.parts[id].shapes)
  if(shapes.length>512 || shapes.reduce((sum,s)=>sum+s.points.length,0)>16384)return invalid('衣物超过形状或顶点预算。')
  const solids={} as Record<typeof partIds[number],MultiPolygon>
  const bareSleeve=(id: typeof partIds[number])=>(id==='leftSleeve'||id==='rightSleeve')&&design.parts[id].shapes.length===0
  try {
    for(const id of partIds) {
      const parts=design.parts[id].shapes
      if(parts.some(s=>s.points.some(([x])=>x>512)||!simple(s.points)))return invalid(`${partNames[id]}：多边形自交、退化或越界。`)
      const all=union(parts.map(s=>[s.points]))
      if(area(clipping.difference(all,[pose.allowed[id]]))>1e-6)return invalid(`${partNames[id]}：超出容许区域。`)
      solids[id]=union(parts.filter(s=>s.opacity===1).map(s=>[s.points]))
      if(!bareSleeve(id)&&area(clipping.difference([pose.coverage[id]],solids[id]))>1e-6)return invalid(`${partNames[id]}：覆盖不足。`)
    }
    for(const seam of pose.seams) for(const id of seam.parts) {
      if(!bareSleeve(id)&&area(clipping.difference([seam.region],solids[id]))>1e-6)return invalid(`${partNames[id]}：接缝不连续。`)
    }
  } catch(error) {
    if(error instanceof AppError)throw error
    return invalid('衣物几何运算失败，旧衣保持不变。')
  }
  return design
}

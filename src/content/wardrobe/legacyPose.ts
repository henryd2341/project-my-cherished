export type Point = [number, number]
const rect = (left: number, top: number, right: number, bottom: number): Point[] => [[left, top], [right, top], [right, bottom], [left, bottom]]
export const partNames = { collar: '领口', leftSleeve: '画面左袖', rightSleeve: '画面右袖', bodice: '衣身', skirt: '裙摆' } as const
export type PartId = keyof typeof partNames
export const partIds = Object.keys(partNames) as PartId[]
export const pose = {
  version: 'maeve-v2-pose-1', width: 512, height: 1024, grid: 2,
  anchors: { neck: [276, 274], leftShoulder: [216, 280], rightShoulder: [344, 280], waist: [276, 402], leftWrist: [148, 518], rightWrist: [408, 522] },
  allowed: {
    collar: rect(208, 244, 350, 316), bodice: rect(204, 250, 354, 416),
    leftSleeve: [[180,256],[232,256],[234,358],[208,436],[180,530],[120,522],[118,468],[148,396]] as Point[],
    rightSleeve: [[330,256],[360,260],[382,334],[436,476],[434,534],[390,540],[354,458],[326,368]] as Point[],
    skirt: [[216,386],[336,386],[368,462],[416,580],[456,690],[430,724],[342,746],[204,748],[120,728],[96,686],[150,540],[188,446]] as Point[],
  },
  coverage: {
    collar: rect(274,278,278,282), bodice: rect(226,302,326,398),
    leftSleeve: rect(210,278,218,294), rightSleeve: rect(340,278,348,294),
    skirt: rect(224,410,330,584),
  },
  seams: [
    { parts: ['bodice', 'skirt'] as PartId[], region: rect(226,394,326,404) },
    { parts: ['bodice', 'leftSleeve'] as PartId[], region: rect(214,280,218,304) },
    { parts: ['bodice', 'rightSleeve'] as PartId[], region: rect(340,280,344,304) },
  ],
} as const

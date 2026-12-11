export const partNames = { footwear:'鞋袜', bodice:'衣身', leftSleeve:'画面左袖', rightSleeve:'画面右袖', skirt:'裙摆', collar:'领口' } as const
export type PartId = keyof typeof partNames
export const partIds = Object.keys(partNames) as PartId[]
// Inclusive pixel coordinates, in draw order (collar on top).
export const pose = {
  version:'maeve-128x256-v1', width:128, height:256,
  allowed: { footwear:[37,180,90,255], bodice:[40,66,89,113], collar:[47,65,83,85], leftSleeve:[18,68,53,134], rightSleeve:[77,68,110,134], skirt:[17,98,112,194] },
  coverage: { bodice:[50,82,78,102], skirt:[45,119,83,145], collar:[65,73,65,73] },
  seams: { waist:[54,106,76,106], leftShoulder:[47,74,48,75], rightShoulder:[81,74,82,75] },
} as const

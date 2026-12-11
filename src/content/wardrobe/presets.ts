import initial from './canvas/initial.json'
import berry from './canvas/berry.json'
import sage from './canvas/sage.json'
import {validateGarment} from '../../domain/garment'
export const garmentPresets=[initial,berry,sage].map((source,i)=>({design:validateGarment(source),price:i===0?0:300}))

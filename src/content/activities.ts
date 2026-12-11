import { conversations } from './conversations'
import { workActivities } from './work'
import { explorationActivity } from './exploration'
import { eventActivities } from './events'

export const activities = { ...conversations, ...workActivities, ...eventActivities, explore_river: explorationActivity }

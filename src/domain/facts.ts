import { z } from 'zod'

export const characterIdSchema = z.enum(['parent', 'daughter', 'jocelyn', 'hudson', 'berenice'])
export const factSchema = z.object({
  id: z.uuid(), runId: z.uuid(), text: z.string().min(1).max(4000), kind: z.enum(['experience', 'promise', 'relationship', 'personality']),
  subjectIds: z.array(characterIdSchema).min(1), sourceRecordId: z.uuid(), sourceMessageIds: z.array(z.uuid()).min(1), knownBy: z.array(characterIdSchema).min(1),
  disclosures: z.array(z.object({ characterId: characterIdSchema, sourceRecordId: z.uuid(), sourceMessageIds: z.array(z.uuid()).min(1), method: z.string().min(1) }).strict()),
  supersedesFactId: z.uuid().optional(),
}).strict()
export type Fact = z.infer<typeof factSchema>

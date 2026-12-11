import { z } from 'zod'

const ordinal = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const blockIdSchema = z.string().regex(/^[a-z][a-z0-9_]*$/).refine(id => !['constructor', 'prototype', '__proto__'].includes(id))
export const worldBlockSchema = z.object({ id: blockIdSchema, constant: z.boolean(), priority: z.number().finite(), keywords: z.array(z.string().min(1)), adhere: ordinal, cooldown: ordinal, sourceOrder: ordinal, template: z.string() }).strict()
export type WorldBlock = z.infer<typeof worldBlockSchema>
export const activationCursorSchema = z.object({ ordinal, blocks: z.record(blockIdSchema, z.object({ adhereThrough: ordinal, cooldownThrough: ordinal }).strict()) }).strict()
export type ActivationCursor = z.infer<typeof activationCursorSchema>
export const emptyCursor = (): ActivationCursor => ({ ordinal: 0, blocks: {} })
export const triggerWindowSchema = z.object({ previousAssistantMessageId: z.uuid().optional(), currentUserMessageId: z.uuid().optional() }).strict()
export type TriggerWindow = z.infer<typeof triggerWindowSchema>
export const activationSnapshotSchema = z.object({ contextRequestId: z.uuid(), ordinal, triggerWindow: triggerWindowSchema, selectedBlockIds: z.array(blockIdSchema), cursorBefore: activationCursorSchema, cursorAfter: activationCursorSchema, contentVersion: z.literal(1) }).strict()
export type ActivationSnapshot = z.infer<typeof activationSnapshotSchema>
export const contextActivationSchema = z.object({ narrative: activationCursorSchema, clothing: activationCursorSchema }).strict()
export const initialActivation = () => ({ narrative: emptyCursor(), clothing: emptyCursor() })
export const interactionContextSchema = z.object({ entry: activationCursorSchema, requests: z.array(z.object({ group: z.enum(['dialogue', 'settlement']), activation: activationSnapshotSchema }).strict()) }).strict()

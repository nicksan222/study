import type { chatMessageSchema, messageVersionSchema } from './schemas.ts';

export type ChatMessage = typeof chatMessageSchema.Type;

export type MessageVersion = typeof messageVersionSchema.Type;

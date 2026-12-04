import { z } from 'zod';

export const NoteMode = { Notebook: 'notebook', Assistant: 'assistant' } as const;

export type NoteMode = (typeof NoteMode)[keyof typeof NoteMode];

export const noteModes = [NoteMode.Notebook, NoteMode.Assistant] as const;

export const noteModeSchema = z.enum(noteModes);

export const messageFormats = ['text', 'document'] as const;

export const messageFormatSchema = z.enum(messageFormats);

import { z } from 'zod';

import { noteIdSchema, pageIdSchema, pageVersionIdSchema, projectIdSchema } from '../../api/ids.ts';
import { pageTitleSchema } from '../entities/page.entity.ts';

export const pageKeySchema = z.object({ id: pageIdSchema, noteId: noteIdSchema.optional() });

export const versionKeySchema = z.object({ id: pageVersionIdSchema });

export const metadataSchema = z.object({
  id: pageIdSchema,
  title: pageTitleSchema,
  description: z.string().trim().max(100000).nullable(),
  expectedTitle: pageTitleSchema,
  expectedDescription: z.string().nullable()
});

export const archiveSchema = z.object({ id: pageIdSchema, archived: z.boolean() });

export const linkSchema = z.object({ pageId: pageIdSchema, noteId: noteIdSchema });

export const projectLinkSchema = z.object({ pageId: pageIdSchema, projectId: projectIdSchema });

export type PageKey = z.infer<typeof pageKeySchema>;

export type VersionKey = z.infer<typeof versionKeySchema>;

export type PageMetadataInput = z.infer<typeof metadataSchema>;

export type ArchivePageInput = z.infer<typeof archiveSchema>;

export type PageLink = z.infer<typeof linkSchema>;

export type PageProjectLink = z.infer<typeof projectLinkSchema>;

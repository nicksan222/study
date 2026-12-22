import type { SourceId } from '@study/server/api';

import { localFamily } from '#client/lib/local-state.ts';

/** The material left open for each subject, kept while a draft becomes a note and between notes. */
export const openMaterial = localFamily((_project: string): SourceId | undefined => undefined);

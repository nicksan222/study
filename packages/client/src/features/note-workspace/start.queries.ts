import type { NoteId } from '@study/server/api';

import { localCell } from '#client/lib/local-state.ts';

type CreationFlow = { id?: NoteId; scope?: string | null; uncertain?: boolean; pending?: boolean };

export const creationFlow = localCell<CreationFlow>({});

import type { NoteId } from '@study/contracts';

import { localCell } from './local-state';

type CreationFlow = { id?: NoteId; scope?: string | null; uncertain?: boolean; pending?: boolean };

export const creationFlow = localCell<CreationFlow>({});

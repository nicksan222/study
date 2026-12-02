import type { NoteId } from '@study/contracts';
import { Atom } from 'effect/reactivity';

type CreationFlow = { id?: NoteId; scope?: string | null; uncertain?: boolean; pending?: boolean };

export const creationFlow = Atom.make<CreationFlow>({}).pipe(Atom.keepAlive);

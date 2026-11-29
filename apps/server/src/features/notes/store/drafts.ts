/** @file Saves provisional drafts through the canonical note store. */

import type { ProjectId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { NoteStore } from './index.ts';

export function saveDraft(tx: Transaction, project: ProjectId | undefined, title: string) {
  return tx.store(NoteStore).createNote({ project, title, titleSource: 'provisional' });
}

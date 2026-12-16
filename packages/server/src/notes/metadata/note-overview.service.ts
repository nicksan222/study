import { Injectable } from '@nestjs/common';
import { executionIdSchema } from '@study/server/api';

import { DatabaseService } from '#core/database/database.service';

import { WorkflowsService } from '../../workflows/workflows.service.ts';
import { noteExcerpt } from '../context/support/excerpt.ts';
import type { NoteWorkInput, NoteWorkPage } from '../dto/note-work.dto.ts';
import type { NoteSummaries } from '../entities/note-summary.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import { noteDeleting } from '../notes.repository.ts';

/** Lists notes with their background activity. */
@Injectable()
export class NoteOverviewService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteAuthoringRepository,
    private readonly workflows: WorkflowsService
  ) {}

  /** A page of the note's unfinished background work, newest first. */
  async noteWork(input: NoteWorkInput): Promise<NoteWorkPage> {
    return this.database.read(async (tx) => {
      if (!(await this.repository.note(tx, input.noteId)) || (await noteDeleting(tx, input.noteId)))
        throw featureErrors.notFound('Note is unavailable');

      const rows = await this.repository.workItems(tx, input.noteId, input.limit + 1, input.before);
      const more = rows.length > input.limit;

      if (more) rows.pop();

      const items = await Array.fromAsync(rows, async ({ executionId, ...item }) => ({
        ...item,
        execution: await this.workflows.executionInTransaction(
          tx,
          executionIdSchema.parse(executionId)
        )
      }));

      if (!more) return { items, next: null };

      const { id, createdAtMs } = items.at(-1)!.execution;

      return { items, next: { id, createdAtMs } };
    });
  }

  async noteSummaries(): Promise<NoteSummaries> {
    return {
      items: await this.database.read(async (tx) =>
        (await this.repository.summaries(tx)).map(({ text, ...row }) => ({
          ...row,
          excerpt: text === null ? null : noteExcerpt(text),
          running: row.activity !== 'idle'
        }))
      )
    };
  }
}

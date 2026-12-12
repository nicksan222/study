import { Injectable } from '@nestjs/common';

import type { NoteId, VersionId } from '../../api/ids.ts';
import * as featureErrors from '../errors.ts';
import type { AssistantRun, AssistantScope, AssistantToolContext } from './assistant-runs.types.ts';

/** Assistant replies in progress, by the run id their tools receive. */
@Injectable()
export class AssistantRuns {
  private readonly runs = new Map<string, AssistantRun>();

  /** Registers `scope` for `runId` until the returned function is called. */
  open(runId: string, scope: AssistantScope): () => void {
    this.runs.set(runId, { ...scope, ordinals: new Map() });

    return () => this.runs.delete(runId);
  }

  /** The notebook the tools of a scoped reply may reach. */
  scope(context: AssistantToolContext): NoteId {
    const run = this.run(context);

    if (!run) throw featureErrors.unsupported('Notebook tools need a notebook Assistant reply');

    return run.noteId;
  }

  /** The receipt key of the next call of `name`, when the run answers a recorded question. */
  receipt(
    context: AssistantToolContext,
    name: string
  ): { readonly versionId: VersionId; readonly name: string; readonly ordinal: number } | null {
    const run = this.run(context);

    if (!run || run.versionId === undefined) return null;

    const ordinal = (run.ordinals.get(name) ?? 0) + 1;

    run.ordinals.set(name, ordinal);

    return { versionId: run.versionId, name, ordinal };
  }

  private run(context: AssistantToolContext | undefined) {
    const runId = context?.request?.runId;

    return runId === undefined ? undefined : this.runs.get(runId);
  }
}

import { createBlock } from '@study/server/api';
import type { FakeCall } from '@nestjs/ai/testing';

import { WorkflowControlService } from '../../../src/core/workflows/workflow-control.service.ts';
import { NotesService } from '../../../src/notes/notes.service.ts';
import { PagesService } from '../../../src/pages/pages.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import { SourcesService } from '../../../src/sources/sources.service.ts';
import type { World } from './world.ts';

const evidence = 'Meiosis produces four distinct gametes.';
const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};
const log: string[] = [];

function answer(call: FakeCall) {
  const format = (call.options as { responseFormat?: { type: string; schema?: unknown } }).responseFormat;
  log.push(
    JSON.stringify({
      i: call.instructions?.slice(0, 300),
      u: call.lastUserMessage?.slice(0, 600),
      tools: call.tools,
      results: call.toolResults.length,
      format: format?.type,
      schema: format?.schema
    })
  );
  if (format?.type === 'json')
    return { object: { kind: call.lastUserMessage?.includes('?') ? 'question' : 'note' } };
  if (call.tools.includes('update_review_settings') && call.toolResults.length === 0)
    return { toolCalls: [{ name: 'update_review_settings', input: { newCardsPerDay: 15 } }] };

  return 'Meiosis yields four distinct gametes [1].';
}

/** x */
export async function populateNotes({ app, model, settle }: World): Promise<void> {
  const step = async (name: string, run: () => unknown) => {
    log.push(`## ${name}`);
    try {
      const value = await run();
      const results = await settle();
      const again = await settle();
      for (const r of [...results, ...again]) if (r.status === 'rejected') log.push(`REJ ${String(r.reason).slice(0, 300)}`);
      return value;
    } catch (error) {
      log.push(`ERR ${error instanceof Error ? error.stack : String(error)}`);
    } finally {
      const runs = await app.get(WorkflowControlService).list({});
      log.push(JSON.stringify(runs.map((r) => [(r as any).workflow ?? (r as any).name, (r as any).status])));
      await Bun.write('/tmp/claude-0/s/440264082592/scratchpad/j/notes-log.txt', log.join('\n'));
    }
  };
  for (let i = 0; i < 60; i++) model.reply(answer);

  const pages = app.get(PagesService);
  const notes = app.get(NotesService);
  const sources = app.get(SourcesService);
  const project = app.get(ProjectsService).create({ name: 'Genetics' });
  const source = sources.create({
    name: 'meiosis.txt',
    bytes: new TextEncoder().encode(evidence),
    projectId: project.id
  });
  await step('source', () => {});
  const note = notes.create({ project: project.id, title: 'Genetics seminar' });

  await step('page', () =>
    pages.create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      title: 'Meiosis',
      noteId: note.id,
      document: {
        blocks: [
          createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: evidence, marks: [] }] })
        ],
        meta
      }
    })
  );
  await step('ask', () =>
    notes.ask({
      noteId: note.id,
      intentKey: crypto.randomUUID(),
      expectedSelectionRevision: 0n,
      text: 'Summarise meiosis.',
      sourceIds: [source.id]
    })
  );
  await step('section', () =>
    notes.postMessage({ noteId: note.id, text: 'Prophase condenses the chromosomes.', requestReply: false })
  );
  await step('question', () =>
    notes.postMessage({ noteId: note.id, text: 'What does meiosis produce?', requestReply: false })
  );
  const first = notes.create({ project: project.id, title: 'Lecture one' });
  const second = notes.create({ project: project.id, title: 'Lecture two' });
  await step('merge-prep', () => {
    notes.postMessage({ noteId: first.id, text: 'Homologous chromosomes pair up.', requestReply: false });
    notes.postMessage({ noteId: second.id, text: 'Crossing over shuffles alleles.', requestReply: false });
  });
  await step('merge', () => notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: crypto.randomUUID() }));
  const spare = notes.create({ project: project.id, title: 'Scratch' });
  await step('spare', () => {
    notes.postMessage({ noteId: spare.id, text: 'Discard this.', requestReply: false });
  });
  await step('delete', () => {
    notes.captureNoteContext({ noteId: spare.id, intentKey: crypto.randomUUID(), instruction: '', preferences: {} });
    notes.delete({ id: spare.id });
  });
  const chat = notes.newAssistantNote({ key: crypto.randomUUID() });
  const asked = (await step('assistant', () =>
    notes.assistantAsk({ noteId: chat.id, text: 'Show fifteen new cards a day.', intentKey: crypto.randomUUID() })
  )) as { userMessageId: any } | undefined;
  await step('memory', () => {
    if (asked)
      notes.saveAssistantMemory({ noteId: chat.id, throughMessageId: asked.userMessageId, summary: 'Prefers fifteen new cards a day.', updatedAtMs: 1n });
  });
}

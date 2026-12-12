import type { FakeModelCall } from '@nestjs/ai/testing';

import { NotesService } from '../../../src/notes/notes.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import { SourcesService } from '../../../src/sources/sources.service.ts';
import { createPage } from './population.ts';
import type { World } from './population.ts';

const evidence = 'Meiosis produces four distinct gametes.';

function respond(call: FakeModelCall) {
  const answered = call.toolResults.length > 0;

  if (call.tools.includes('update_review_settings'))
    return answered
      ? 'New cards are now limited to fifteen a day.'
      : { toolCalls: [{ name: 'update_review_settings', input: { newCardsPerDay: 15 } }] };

  if (call.tools.includes('sources'))
    return answered
      ? 'Meiosis yields four distinct gametes [1].'
      : { toolCalls: [{ name: 'sources', input: { query: 'meiosis gametes' } }] };

  if (call.options.responseFormat?.type === 'json') return { object: { kind: 'note' } };

  return 'Meiosis overview';
}

/** Notebooks with a cited reply, an answered question, a merge, a deletion and an assistant chat that changed a setting. */
export async function populateNotes({ app, model, settle }: World): Promise<void> {
  const notes = app.get(NotesService);
  const project = app.get(ProjectsService).create({ name: 'Genetics' });
  const source = app.get(SourcesService).create({
    name: 'meiosis.txt',
    bytes: new TextEncoder().encode(evidence),
    projectId: project.id
  });
  const finish = async (calls: number) => {
    for (let call = 0; call < calls; call += 1) model.reply(respond);

    await settle();
  };
  const jot = (noteId: (typeof note)['id'], text: string) =>
    notes.postMessage({ noteId, text, requestReply: false });

  await settle();

  const note = notes.create({ project: project.id, title: 'Genetics seminar' });

  createPage(app, 'Meiosis', evidence, note.id);
  notes.ask({
    noteId: note.id,
    intentKey: crypto.randomUUID(),
    expectedSelectionRevision: 0n,
    text: 'Summarise meiosis.',
    sourceIds: [source.id]
  });
  await finish(4);

  const first = notes.create({ project: project.id, title: 'Lecture one' });
  const second = notes.create({ project: project.id, title: 'Lecture two' });
  const spare = notes.create({ project: project.id, title: 'Scratch' });

  jot(first.id, 'Homologous chromosomes pair up.');
  jot(second.id, 'Crossing over shuffles alleles.');
  jot(spare.id, 'Spindle fibres attach to kinetochores.');
  await finish(6);
  await notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: crypto.randomUUID() });
  notes.captureNoteContext({
    noteId: spare.id,
    intentKey: crypto.randomUUID(),
    instruction: '',
    preferences: {}
  });
  notes.delete({ id: spare.id });
  await finish(1);

  const chat = notes.newAssistantNote({ key: crypto.randomUUID() });
  const asked = await notes.assistantAsk({
    noteId: chat.id,
    text: 'Show fifteen new cards a day.',
    intentKey: crypto.randomUUID()
  });

  await finish(2);
  notes.saveAssistantMemory({
    noteId: chat.id,
    throughMessageId: asked.userMessageId,
    summary: 'Prefers fifteen new cards a day.',
    updatedAtMs: 1n
  });
}

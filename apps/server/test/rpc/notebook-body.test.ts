/** @file Verifies notebook writes and exact practice evidence over native RPC. */

import { notebookBodyCaptureKey } from '@study/contracts';
import { test } from '@study/testing';

test.server.stable(
  'notebook upgrades preserve prior captures and version autosaves',
  async ({ rpc: { call, reopen }, expect }) => {
    const project = await call('projects.createProject', { name: 'Notes' });
    const note = await call('notes.createNote', { project: project.id, title: 'Notebook' });
    const input = { noteId: note.id };
    const scope = { ...input, projectId: project.id };
    const first = await call('notes.postMessage', { ...input, text: 'First capture' });
    const second = await call('notes.postMessage', { ...input, text: 'Second capture' });
    const archived = await call('notes.postMessage', { ...input, text: 'Archived capture' });

    await call('notes.setItemArchived', {
      ...input,
      target: { kind: 'message', id: archived.id },
      archived: true
    });
    const original = await call('notes.captureStudyEvidence', scope);

    expect(await call('notes.body', input)).toStrictEqual({
      text: 'First capture\n\nSecond capture',
      versionId: null
    });

    const save = { ...input, text: '# Combined\n\n  Spaced\n', expectedVersionId: null };
    const body = await call('notes.saveBody', save);

    expect(body.text).toBe(save.text);
    expect(body.versionId).not.toBeNull();
    expect(await call('notes.saveBody', save)).toStrictEqual(body);
    await expect(call('notes.saveBody', { ...save, text: 'Outdated' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });

    const revised = await call('notes.captureStudyEvidence', scope);
    const oldContext = await call('notes.inspectNoteContext', { requestId: original.contextId });
    const newContext = await call('notes.inspectNoteContext', { requestId: revised.contextId });

    expect(oldContext.messages.map((item) => item.messageId)).toStrictEqual([first.id, second.id]);
    expect(newContext.messages.map((item) => item.text)).toStrictEqual([save.text]);

    const empty = await call('notes.saveBody', {
      ...input,
      text: '',
      expectedVersionId: body.versionId
    });

    expect(empty.text).toBe('');
    expect(empty.versionId).not.toBe(body.versionId);
    expect(await call('notes.body', input)).toStrictEqual(empty);
    await expect(call('notes.captureStudyEvidence', scope)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect(
      (await call('notes.inspectNoteContext', { requestId: revised.contextId })).messages[0]?.text
    ).toBe(save.text);

    await reopen();

    expect(await call('notes.body', input)).toStrictEqual(empty);
  }
);

test.server.stable(
  'a new Markdown notebook persists the original whitespace in a selected version',
  async ({ rpc: { call }, expect }) => {
    const text = '    indented code\n';
    const note = await call('notes.createUntitledNote', {
      initialMessage: { text, notebookBody: true }
    });
    const body = await call('notes.body', { noteId: note.id });

    expect(body.text).toBe(text);
    expect(body.versionId).not.toBeNull();
  }
);

test.server.stable(
  'only the notebook body operation accepts a body capture key',
  async ({ rpc: { call }, expect }) => {
    const note = await call('notes.createNote', { title: 'Notebook' });

    await expect(
      call('notes.postMessage', {
        noteId: note.id,
        text: 'Body capture',
        requestReply: false,
        captureKey: notebookBodyCaptureKey
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
  }
);

test.server.stable(
  'a Markdown notebook requires an initial body',
  async ({ rpc: { call }, expect }) => {
    await expect(
      call('notes.createUntitledNote', { initialMessage: { text: ' \n', notebookBody: true } })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
  }
);

test.server.stable(
  'merged Markdown bodies use the latest text of each notebook and retain copied history',
  async ({ rpc: { call }, expect }) => {
    const first = await call('notes.createNote', { title: 'First notebook' });
    const second = await call('notes.createNote', { title: 'Second notebook' });

    await call('notes.postMessage', { noteId: first.id, text: 'Replaced capture' });
    await call('notes.saveBody', {
      noteId: first.id,
      text: 'Current body',
      expectedVersionId: null
    });
    await call('notes.postMessage', { noteId: second.id, text: 'Legacy body' });
    const input = { noteIds: [second.id, first.id], intentKey: 'merge-markdown' };
    const merged = await call('notes.mergeNotes', input);
    const noteId = merged.id;

    expect((await call('notes.body', { noteId })).text).toBe('Current body\n\nLegacy body');
    const thread = await call('notes.thread', { noteId, limit: 10 });
    const versions = thread.items.flatMap((item) => item.versions);

    expect(versions.map((version) => version.text)).toContain('Replaced capture');
    expect((await call('notes.mergeNotes', input)).id).toBe(noteId);
  }
);

import { workflowEvents } from '@study/db';
import { decodeEvent } from '@study/server';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Tests conversion receipts and preservation of original message versions.           │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks durable deduplication and concurrent message edits.                             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Tests use public services with migrated temporary SQLite databases.                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Notes } from '#server/features/notes/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { withTestPublication } from '#testing/publication';

type Publication = Parameters<typeof withTestPublication>[1];

/** Notes with sources and settings, plus the committed events and guarded publication. */
async function conversionHost(feature: test.server.Context['feature']) {
  const host = await feature(Layer.mergeAll(Notes.layer, Sources.layer, Settings.layer));
  const rows = () => host.context.db.orm.select().from(workflowEvents).all();

  return {
    notes: await host.use(Notes),
    settings: await host.use(Settings),
    rows,
    generations: () =>
      rows()
        .map((row) => decodeEvent(row.payload))
        .filter((event) => event.type === 'NoteGenerationRequested'),
    publish: (action: (notes: typeof Notes.Service) => Publication) =>
      host.run(Notes.use((notes) => withTestPublication(host.context, action(notes))))
  };
}

/** One draft message and the conversion request for its active version. */
async function converted(notes: Awaited<ReturnType<typeof conversionHost>>['notes'], text: string) {
  const note = await notes.createNote({ title: 'Conversion' });
  const message = await notes.postMessage({ noteId: note.id, text, requestReply: false });
  const input = {
    messageId: message.id,
    expectedActiveVersionId: message.activeVersionId!,
    strategyId: 'chatgpt'
  };

  return { note, message, input, receipt: await notes.convertMessage(input) };
}

const automaticConversion = async (
  settings: Awaited<ReturnType<typeof conversionHost>>['settings']
) =>
  settings.saveWorkspacePreferences({
    ...(await settings.workspacePreferences()),
    textConversionMode: 'automatic'
  });

test.server.stable(
  'conversion deduplicates requests, preserves originals and retains results after edits',
  async ({ feature, expect }) => {
    const { notes, publish } = await conversionHost(feature);
    const { message, input, receipt } = await converted(notes, 'A broken\nparagraph [1].');

    expect(await notes.convertMessage(input)).toEqual(receipt);
    const pending = await notes.message(message.id);

    expect(pending.activeVersionId).toBe(message.activeVersionId);
    expect(pending.versions).toHaveLength(2);
    await notes.editMessage({ messageId: message.id, text: 'My newer edit.' });
    const edited = await notes.message(message.id);

    await publish((service) =>
      service.publishReply({
        requestId: receipt.requestId,
        text: 'A broken paragraph [1].',
        citations: []
      })
    );
    const completed = await notes.message(message.id);

    expect(completed.activeVersionId).toBe(edited.activeVersionId);
    expect(completed.versions.find((v) => v.id === receipt.versionId)).toMatchObject({
      text: 'A broken paragraph [1].',
      status: 'complete',
      basedOn: message.activeVersionId,
      origin: 'convert'
    });
    expect(completed.versions[0]?.text).toBe('A broken\nparagraph [1].');
    expect(await notes.convertMessage(input)).toEqual(receipt);
  }
);

test.server.stable(
  'automatic conversion is opt-in and uses the same durable request as the button',
  async ({ feature, expect }) => {
    const { notes, settings, generations } = await conversionHost(feature);
    const note = await notes.createNote({ title: 'Automatic' });
    const manual = await notes.postMessage({
      noteId: note.id,
      text: 'Two\nlines.',
      requestReply: false
    });

    expect(manual.versions).toHaveLength(1);
    expect(generations().some((event) => event.messageId === manual.id)).toBe(false);
    await automaticConversion(settings);
    const automatic = await notes.postMessage({
      noteId: note.id,
      text: 'More\nlines.',
      requestReply: false
    });

    expect(automatic.versions).toHaveLength(2);
    const input = {
      messageId: automatic.id,
      expectedActiveVersionId: automatic.activeVersionId!,
      strategyId: 'chatgpt'
    };
    const receipt = await notes.convertMessage(input);

    expect(receipt.versionId).toBe(
      automatic.versions.find((version) => version.origin === 'convert')?.id
    );
    expect((await notes.message(automatic.id)).versions).toHaveLength(2);
    expect(
      (await notes.replySnapshot({ requestId: receipt.requestId })).generation?.conversion
        ?.strategyId
    ).toBe('chatgpt');
    await expect(notes.convertMessage({ ...input, strategyId: 'missing' })).rejects.toBeDefined();
  }
);

test.server.stable(
  'failed conversions retain their payload, unblock replies and support exact retry or discard',
  async ({ feature, expect }) => {
    const { notes, generations, publish } = await conversionHost(feature);
    const { note, message, input, receipt } = await converted(notes, 'Broken\ntext.');
    const fail = () => publish((service) => service.failConversion(receipt).pipe(Effect.asVoid));

    await expect(notes.requestReply({ noteId: note.id })).rejects.toBeDefined();
    await fail();
    const failed = await notes.message(message.id);

    expect(failed.versions.at(-1)).toMatchObject({
      status: 'failed',
      generationRequestId: receipt.requestId
    });
    expect(failed.activeVersionId).toBe(message.activeVersionId);
    expect((await notes.requestReply({ noteId: note.id })).requestId).toBeTruthy();
    const rewrite = await notes.rewriteMessage({ messageId: message.id, origin: 'improve' });

    expect(
      (await notes.message(message.id)).versions.find((version) => version.id === receipt.versionId)
        ?.status
    ).toBe('failed');
    await expect(notes.convertMessage(input)).rejects.toBeDefined();
    await publish((service) => service.abandonReply(rewrite).pipe(Effect.asVoid));

    expect(await notes.convertMessage(input)).toEqual(receipt);
    expect(await notes.convertMessage(input)).toEqual(receipt);
    expect(generations().filter((event) => event.requestId === receipt.requestId)).toHaveLength(2);
    expect((await notes.message(message.id)).versions.at(-1)?.status).toBe('pending');
    await fail();
    await notes.deleteMessageVersion({ messageId: message.id, versionId: receipt.versionId });
    expect((await notes.message(message.id)).versions).toHaveLength(1);
  }
);

test.server.stable(
  'failed conversion retry rejects a base version that is no longer active',
  async ({ feature, expect }) => {
    const { notes, rows, publish } = await conversionHost(feature);
    const { message, input, receipt } = await converted(notes, 'Original\ntext.');

    await publish((service) => service.failConversion(receipt).pipe(Effect.asVoid));
    await notes.editMessage({ messageId: message.id, text: 'A newer edit.' });
    const edited = await notes.message(message.id);
    const events = rows();

    await expect(notes.convertMessage(input)).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(await notes.message(message.id)).toEqual(edited);
    expect(edited.versions.find((version) => version.id === receipt.versionId)?.status).toBe(
      'failed'
    );
    expect(rows()).toEqual(events);
  }
);

test.server.stable(
  'Ask schedules automatic conversion once after capturing its original reply input',
  async ({ feature, expect }) => {
    const { notes, settings, rows, generations, publish } = await conversionHost(feature);
    const manualNote = await notes.createNote({ title: 'Manual Ask' });
    const manual = await notes.ask({
      noteId: manualNote.id,
      intentKey: 'manual-ask',
      expectedSelectionRevision: 0n,
      text: 'Manual\ninput.'
    });

    expect((await notes.message(manual.userMessageId)).versions).toHaveLength(1);
    await automaticConversion(settings);
    const note = await notes.createNote({ title: 'Automatic Ask' });
    const input = {
      noteId: note.id,
      intentKey: 'automatic-ask',
      expectedSelectionRevision: 0n,
      text: 'Original\nAsk input.'
    };
    const asked = await notes.ask(input);
    const message = await notes.message(asked.userMessageId);

    expect(message.versions).toHaveLength(2);
    expect(message.activeVersionId).toBe(asked.userVersionId);
    const conversion = message.versions.find((version) => version.origin === 'convert')!;

    expect(conversion).toMatchObject({ status: 'pending', basedOn: asked.userVersionId });
    expect((await notes.replySnapshot(asked)).messages.at(-1)).toMatchObject({
      messageId: message.id,
      versionId: asked.userVersionId,
      text: 'Original\nAsk input.'
    });
    const conversionEvents = generations().filter((event) => event.messageId === message.id);

    expect(conversionEvents).toHaveLength(1);
    expect(conversionEvents[0]).toMatchObject({ versionId: conversion.id, operation: 'rewrite' });
    const receipt = await notes.convertMessage({
      messageId: message.id,
      expectedActiveVersionId: asked.userVersionId,
      strategyId: 'chatgpt'
    });

    expect(receipt.versionId).toBe(conversion.id);
    await publish((service) => service.failConversion(receipt).pipe(Effect.asVoid));
    const events = rows();

    expect(await notes.ask(input)).toEqual(asked);
    expect(rows()).toEqual(events);
    expect(
      (await notes.message(message.id)).versions.find((version) => version.id === conversion.id)
        ?.status
    ).toBe('failed');
  }
);

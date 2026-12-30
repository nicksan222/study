import { sequenceNames, shortStyles } from '@study/server/api';
import type { Short } from '@study/server/api';
import { test } from '@study/tooling/testing/unit';

import { testApplication } from '#tooling/testing/application';

import { seedDatabase } from './seed.ts';
import { testDatabase } from './test-database.ts';

test('seeded coursework opens through the real application', async ({
  temporaryDirectory,
  onTestFinished,
  expect
}) => {
  const { path: databasePath } = await testDatabase({ temporaryDirectory, onTestFinished });

  await seedDatabase(databasePath);

  const app = await testApplication({ onTestFinished }, { databasePath });
  const { client } = app;

  const sources = await client.sources.list({ limit: 100 });

  expect(sources.items).toHaveLength(28);

  for (const source of sources.items) {
    const exported = await client.sources.sourceExport({ id: source.id });
    const extraction = await client.sources.currentExtraction({ id: source.id });

    expect(exported.bytes.length).toBeGreaterThan(0);

    if (source.kind === 'other' || source.kind === 'archive') expect(extraction).toBeNull();
    else expect(extraction?.document.blocks.length).toBeGreaterThan(0);

    expect(source.createdAt).toBeLessThan(BigInt(Math.floor(Date.now() / 1000)));
  }

  const projects = await client.projects.list({ limit: 100 });

  expect(projects.items).toHaveLength(5);

  for (const project of projects.items) {
    const notes = await client.notes.list({ limit: 100, project: project.id });
    const expected = project.name === 'Cell Biology' ? 11 : 10;

    expect(notes.items).toHaveLength(expected);
    expect(new Set(notes.items.map((note) => note.title)).size).toBe(expected);

    for (const note of notes.items) {
      const body = await client.notes.body({ noteId: note.id });

      expect(body.text.split(/\s+/u).length, note.title).toBeGreaterThan(300);
      expect(body.text, note.title).toMatch(/^## /mu);
    }

    const chats = await Promise.all(
      notes.items.map(async (note) => {
        const chat = await client.notes.noteAssistant({ noteId: note.id });

        return client.notes.thread({ noteId: chat.id, limit: 100 });
      })
    );

    expect(chats.filter((thread) => thread.items.length > 0).length).toBeGreaterThanOrEqual(5);

    const attempts = await client.learning.attempts({ projectId: project.id, limit: 100 });

    expect(attempts.items.length).toBeGreaterThanOrEqual(2);

    for (const { attempt } of attempts.items) {
      const { questions } = await client.learning.attempt({ attemptId: attempt.id });

      expect(attempt.status).toBe('completed');
      expect(questions.length).toBeGreaterThan(0);
    }

    const due = await client.learning.dueCards({ projectId: project.id, limit: 100 });

    expect(due.items.length).toBeGreaterThan(0);
  }

  const chats = await client.notes.assistantChats({ limit: 100 });

  expect(chats.items.map((chat) => chat.title).sort()).toEqual([
    'Correlation or causation in my report?',
    'Planning a three-exam week',
    'Why do I forget cards I rated easy?'
  ]);

  const pages = await client.pages.list({ limit: 100, archived: false });

  expect(pages.items).toHaveLength(16);

  for (const page of pages.items) {
    const detail = await client.pages.get({ id: page.id });

    expect(detail.version?.document.blocks.length).toBeGreaterThan(0);
    expect(detail.projectIds).toHaveLength(1);
  }

  const materials = await client.materials.list({ limit: 100, archived: false });

  expect(materials.items).toHaveLength(15);

  for (const material of materials.items) {
    const detail = await client.materials.get({ id: material.id });

    expect(detail.version.status).toBe('published');
    expect(detail.projectIds).toHaveLength(1);
  }
});

test('seeded shorts show every state the feed can reopen', async ({
  temporaryDirectory,
  onTestFinished,
  expect
}) => {
  const { path: databasePath } = await testDatabase({ temporaryDirectory, onTestFinished });

  await seedDatabase(databasePath);

  const { client } = await testApplication({ onTestFinished }, { databasePath });
  const { items } = await client.shorts.list({ limit: 100 });
  const ready = items.filter((short) => short.status === 'ready');

  for (const { id, bytes } of ready) {
    const video = await client.shorts.video({ id });
    const poster = await client.shorts.poster({ id });

    expect(video.length + poster.length).toBe(bytes);
    expect(new TextDecoder().decode(video.slice(4, 8))).toBe('ftyp');
    expect(poster.slice(0, 2)).toEqual(new Uint8Array([0xff, 0xd8]));
  }

  expect(ready).toHaveLength(9);
  expect(new Set(items.map((short) => short.style))).toEqual(new Set(shortStyles));
  expect(new Set(items.map((short) => short.sequence))).toEqual(new Set(sequenceNames));
  expect(new Set(items.map((short) => short.language))).toEqual(new Set(['english', 'italian']));
  expect(items.filter((short) => short.parts > 1).map((short) => short.part)).toEqual([1, 2]);
  expect(items.filter((short) => short.status === 'failed')).toMatchObject([
    { errorKind: 'internal', durationMs: null }
  ]);

  for (const matches of [
    (short: Short) => !short.voiced && short.status === 'ready',
    (short: Short) => short.question !== null,
    (short: Short) => short.projectId === undefined
  ]) {
    expect(items.some(matches)).toBe(true);
    expect(items.every(matches)).toBe(false);
  }

  const { items: played } = await client.shorts.list({ limit: 100, order: 'oldest' });
  const unwatched = played.filter((short) => !short.watched);

  expect(played.filter((short) => short.watched).map(({ title }) => title)).toEqual([
    'The pump that never rests',
    'What p = 0.03 really says',
    'L’Ottocento in cinque date'
  ]);

  for (const project of (await client.projects.list({ limit: 100 })).items)
    expect((await client.shorts.start({ projectId: project.id })).id).toBe(
      unwatched.find(({ projectId }) => projectId === project.id)?.id
    );

  await expect(client.shorts.requests()).resolves.toMatchObject([
    { status: 'failed', errorKind: 'rate_limited' }
  ]);
});

import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { jsonSafe, revive } from '#core/workflows/schema-json.service';

import { materialVersionIdSchema } from '../api/ids.ts';
import { NotesService } from '../notes/notes.service.ts';
import { materialAidExportSchema } from './entities/material-version-file.entity.ts';
import { MaterialRetirementService } from './material-retirement.service.ts';
import { MaterialsService } from './materials.service.ts';

const apps: TestApp[] = [];

async function open() {
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({ clock });

  apps.push(app);

  return {
    app,
    clock,
    retirement: app.get(MaterialRetirementService),
    materials: app.get(MaterialsService)
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const decoder = new TextDecoder();

/** Decodes an aid export and checks that the contract accounts for every exported field. */
function decodeAid(bytes: Uint8Array) {
  const raw: unknown = JSON.parse(decoder.decode(bytes));
  const aid = materialAidExportSchema.parse(revive(materialAidExportSchema, raw));

  expect(jsonSafe(aid)).toStrictEqual(raw);

  return aid;
}

const flashcards = {
  kind: 'flashcards' as const,
  cards: [
    { front: '=SUM(A1)', back: 'Formula "quoted"' },
    { front: 'Plain', back: 'Answer' }
  ]
};

describe('MaterialsService', () => {
  test('creates, lists, archives and versions materials', async () => {
    const { materials, clock } = await open();
    const first = await materials.create({ title: 'Cards', content: flashcards, publish: true });

    clock.adjust(1000);
    const second = await materials.create({
      title: 'More cards',
      content: flashcards,
      publish: true
    });

    expect((await materials.get({ id: first.id })).title).toBe('Cards');
    expect(await materials.count({ archived: false })).toBe(2n);
    expect(
      (await materials.list({ limit: 1, archived: false })).items.map((item) => item.id)
    ).toStrictEqual([second.id]);

    const next = await materials.createVersion({
      materialId: first.id,
      content: { kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] },
      publish: true
    });

    expect(
      (await materials.versions({ materialId: first.id, limit: 10 })).items.map((item) => item.id)
    ).toContain(next.id);
    expect((await materials.archive({ id: first.id })).archived_at).not.toBeNull();
    expect((await materials.unarchive({ id: first.id })).archived_at).toBeNull();
    await expect(materials.create({ title: ' ', content: flashcards })).rejects.toThrow(invalid);
    await expect(materials.version({ id: materialVersionIdSchema.parse(999n) })).rejects.toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });

  test('exports flashcards as formula-safe CSV and typed aid JSON', async () => {
    const { materials } = await open();
    const material = await materials.create({ title: 'Cards', content: flashcards, publish: true });
    const version = (await materials.versions({ materialId: material.id, limit: 10 })).items[0]!;
    const csv = await materials.exportMaterialVersion({ id: version.id, format: 'csv' });
    const text = decoder.decode(csv.bytes);

    expect(csv.mediaType).toBe('text/csv; charset=utf-8');
    expect(csv.omissions).toStrictEqual([{ code: 'csv_structure' }]);
    expect(text.split('\r\n')[0]).toBe('"cardId","front","back","versionId","inputs","citations"');
    expect(text).toContain(`"'=SUM(A1)","Formula ""quoted"""`);

    const json = await materials.exportMaterialVersion({ id: version.id, format: 'aid_json' });

    expect(json.filename).toBe(`material-${version.id}.json`);
    expect(decodeAid(json.bytes)).toMatchObject({
      version: { id: version.id, content: { kind: 'flashcards' } },
      citations: []
    });
  });

  test('reports an unknown generation request as not found', async () => {
    const { materials } = await open();

    for (const verifyOnly of [true, false])
      await expect(
        materials.materialGeneration({ requestId: 'unknown', verifyOnly })
      ).rejects.toThrow(expect.objectContaining({ kind: 'not_found' }));
  });

  test('history preview protects the latest versions', async () => {
    const { materials, retirement } = await open();
    const material = await materials.create({ title: 'Cards', content: flashcards, publish: true });

    await materials.createVersion({ materialId: material.id, content: flashcards, publish: true });
    await materials.createVersion({ materialId: material.id, content: flashcards, publish: true });
    const preview = await retirement.previewHistoryPrune({
      materialId: material.id,
      policy: { keepLatest: 1 }
    });

    expect(preview.candidateIds).toHaveLength(2);
    expect(preview.protected).toHaveLength(1);
    expect(preview.token).not.toBe('');
  });

  test('exports quiz answers as formula-safe CSV and typed aid JSON', async () => {
    const { materials } = await open();
    const material = await materials.create({
      title: 'Quiz',
      content: {
        kind: 'quiz',
        questions: [
          {
            kind: 'open',
            prompt: '+1 why?',
            explanation: 'Because',
            referenceAnswer: 'It follows'
          }
        ]
      },
      publish: true
    });
    const version = (await materials.versions({ materialId: material.id, limit: 10 })).items[0]!;
    const csv = decoder.decode(
      (await materials.exportMaterialVersion({ id: version.id, format: 'csv' })).bytes
    );

    expect(csv).toContain(`"'+1 why?"`);

    const aid = decodeAid(
      (await materials.exportMaterialVersion({ id: version.id, format: 'aid_json' })).bytes
    );

    expect(aid.version.content).toMatchObject({ questions: [{ referenceAnswer: 'It follows' }] });
  });

  test('carries material links onto a merged notebook', async () => {
    const { app, materials } = await open();
    const notes = app.get(NotesService);
    const first = await notes.create({ title: 'First' });
    const second = await notes.create({ title: 'Second' });
    const linked = await materials.create({
      title: 'Linked cards',
      content: flashcards,
      noteId: first.id,
      publish: true
    });

    await materials.create({ title: 'Unlinked cards', content: flashcards, publish: true });

    const merged = await notes.mergeNotes({
      noteIds: [first.id, second.id],
      intentKey: crypto.randomUUID()
    });

    expect(
      (await materials.list({ noteId: merged.id, limit: 10, archived: false })).items.map(
        (item) => item.id
      )
    ).toStrictEqual([linked.id]);
  });
});

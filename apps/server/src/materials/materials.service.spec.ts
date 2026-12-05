import { materialAidExportSchema, materialVersionIdSchema } from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { OutboxDispatcher } from '../core/outbox/outbox-dispatcher.service.ts';
import { jsonSafe, revive } from '../core/workflows/schema-json.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { NotesService } from '../notes/notes.service.ts';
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
    const first = materials.create({ title: 'Cards', content: flashcards, publish: true });

    clock.adjust(1000);
    const second = materials.create({ title: 'More cards', content: flashcards, publish: true });

    expect(materials.get({ id: first.id }).title).toBe('Cards');
    expect(materials.count({ archived: false })).toBe(2n);
    expect(
      materials.list({ limit: 1, archived: false }).items.map((item) => item.id)
    ).toStrictEqual([second.id]);

    const next = materials.createVersion({
      materialId: first.id,
      content: { kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] },
      publish: true
    });

    expect(
      materials.versions({ materialId: first.id, limit: 10 }).items.map((item) => item.id)
    ).toContain(next.id);
    expect(materials.archive({ id: first.id }).archived_at).not.toBeNull();
    expect(materials.unarchive({ id: first.id }).archived_at).toBeNull();
    expect(() => materials.create({ title: ' ', content: flashcards })).toThrow(invalid);
    expect(() => materials.version({ id: materialVersionIdSchema.parse(999n) })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });

  test('exports flashcards as formula-safe CSV and typed aid JSON', async () => {
    const { materials } = await open();
    const material = materials.create({ title: 'Cards', content: flashcards, publish: true });
    const version = materials.versions({ materialId: material.id, limit: 10 }).items[0]!;
    const csv = materials.exportMaterialVersion({ id: version.id, format: 'csv' });
    const text = decoder.decode(csv.bytes);

    expect(csv.mediaType).toBe('text/csv; charset=utf-8');
    expect(csv.omissions).toStrictEqual([{ code: 'csv_structure' }]);
    expect(text.split('\r\n')[0]).toBe('"cardId","front","back","versionId","inputs","citations"');
    expect(text).toContain(`"'=SUM(A1)","Formula ""quoted"""`);

    const json = materials.exportMaterialVersion({ id: version.id, format: 'aid_json' });

    expect(json.filename).toBe(`material-${version.id}.json`);
    expect(decodeAid(json.bytes)).toMatchObject({
      version: { id: version.id, content: { kind: 'flashcards' } },
      citations: []
    });
  });

  test('reports an unknown generation request as not found', async () => {
    const { materials } = await open();

    for (const verifyOnly of [true, false])
      expect(() => materials.materialGeneration({ requestId: 'unknown', verifyOnly })).toThrow(
        expect.objectContaining({ kind: 'not_found' })
      );
  });

  test('deletion requires the previewed token and completes through its workflow', async () => {
    const { app, materials, retirement } = await open();
    const material = materials.create({ title: 'Doomed', content: flashcards, publish: true });
    const kept = materials.create({ title: 'Kept', content: flashcards, publish: true });
    const preview = await retirement.previewDeletion({ materialId: material.id });

    await expect(
      retirement.requestDeletion({ materialId: material.id, token: `${preview.token}x` })
    ).rejects.toThrow(invalid);

    const requested = await retirement.requestDeletion({
      materialId: material.id,
      token: preview.token
    });

    expect(requested.status).toBe('pending');
    expect(() => materials.version({ id: material.version.id })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    expect(() => materials.createVersion({ materialId: material.id, content: flashcards })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    await app.get(OutboxDispatcher).dispatch();
    const control = app.get(WorkflowControlService);
    const runs = await control.list({ workflow: 'materials.deletion' });

    expect(runs).toHaveLength(1);
    await Promise.all(runs.map((run) => control.result(run.id)));
    expect(retirement.deletion({ materialId: material.id }).status).toBe('completed');
    expect(materials.count({ archived: false })).toBe(1n);
    expect(materials.get({ id: kept.id }).title).toBe('Kept');
  });

  test('history preview protects the latest versions', async () => {
    const { materials, retirement } = await open();
    const material = materials.create({ title: 'Cards', content: flashcards, publish: true });

    materials.createVersion({ materialId: material.id, content: flashcards, publish: true });
    materials.createVersion({ materialId: material.id, content: flashcards, publish: true });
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
    const material = materials.create({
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
    const version = materials.versions({ materialId: material.id, limit: 10 }).items[0]!;
    const csv = decoder.decode(
      materials.exportMaterialVersion({ id: version.id, format: 'csv' }).bytes
    );

    expect(csv).toContain(`"'+1 why?"`);

    const aid = decodeAid(
      materials.exportMaterialVersion({ id: version.id, format: 'aid_json' }).bytes
    );

    expect(aid.version.content).toMatchObject({ questions: [{ referenceAnswer: 'It follows' }] });
  });

  test('carries material links onto a merged notebook', async () => {
    const { app, materials } = await open();
    const notes = app.get(NotesService);
    const first = notes.create({ title: 'First' });
    const second = notes.create({ title: 'Second' });
    const linked = materials.create({
      title: 'Linked cards',
      content: flashcards,
      noteId: first.id,
      publish: true
    });

    materials.create({ title: 'Unlinked cards', content: flashcards, publish: true });

    const merged = await notes.mergeNotes({
      noteIds: [first.id, second.id],
      intentKey: crypto.randomUUID()
    });

    expect(
      materials.list({ noteId: merged.id, limit: 10, archived: false }).items.map((item) => item.id)
    ).toStrictEqual([linked.id]);
  });
});

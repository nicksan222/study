import { sourceIdSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import { settleSourceIngestion, sourceEventCount } from '../../test/testing/source-workflows.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { NotesService } from '../notes/notes.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { SourcesService } from './sources.service.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

test('creates, reads, pages and counts sources by recency', async () => {
  const clock = new TestClock(1_000_000);

  await using app = await createTestApp({ clock });
  const sources = app.get(SourcesService);
  const project = app.get(ProjectsService).create({ name: 'Physics' });
  const first = sources.create({ name: 'first.txt', bytes: bytes('One'), projectId: project.id });

  clock.adjust(1000);
  const second = sources.create({ name: 'second.md', bytes: bytes('# Two'), projectId: null });

  expect(first).toMatchObject({ kind: 'text', origin: 'attachment', sizeBytes: 3n, uri: null });
  expect(sources.get({ id: first.id })).toStrictEqual(first);
  expect(sources.count({ projectId: project.id })).toBe(1n);
  expect(first.projectId).toBe(project.id);
  const page = sources.list({ limit: 1 });

  expect(page.items.map((item) => item.id)).toStrictEqual([second.id]);
  expect(sources.list({ limit: 1, before: page.next! }).items.map((item) => item.id)).toStrictEqual(
    [first.id]
  );

  const note = app.get(NotesService).create({ title: 'Linked sources', project: project.id });

  app.get(DatabaseService).transaction(['sources'], (tx) => {
    sources.attachInTransaction(tx, { noteId: note.id, sourceId: second.id });
  });
  expect(sources.list({ limit: 10, uploadedFor: project.id }).items).toStrictEqual([second, first]);
  expect(
    sources.list({ limit: 10, uploadedFor: project.id, nameContains: 'SECOND' }).items
  ).toStrictEqual([second]);
  expect(sources.list({ limit: 10, uploadedFor: project.id, projectId: project.id }).items).toEqual(
    [first]
  );

  const unknown = { id: sourceIdSchema.parse(999n) };

  expect(sources.find(unknown)).toBeNull();
  expect(() => sources.get(unknown)).toThrow(missing);
  expect(() => sources.addLink({ url: 'ftp://example.test/', projectId: null })).toThrow(invalid);
});

test('extracts text into a published document and exports exact revisions', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
  const source = sources.create({
    name: 'notes.md',
    bytes: bytes('# Title\n\nBody'),
    projectId: null
  });
  const [run] = await settleSourceIngestion(app);

  expect(run?.status).toBe('fulfilled');
  const extraction = sources.currentExtraction({ id: source.id });

  expect(extraction?.document.blocks.map((block) => block.text)).toStrictEqual(['Title', 'Body']);
  expect(sources.sourceProcessing({ id: source.id })).toMatchObject({
    revision: 1,
    documentId: extraction!.snapshotId
  });
  expect(sourceEventCount(app, 'SourceIndexed', source.id)).toBe(1);
  expect(sources.sourceExport({ id: source.id }).bytes).toStrictEqual(bytes('# Title\n\nBody'));

  const replaced = sources.replaceSource({
    id: source.id,
    expectedRevision: 1,
    name: 'notes.md',
    bytes: bytes('Second')
  });

  expect(replaced.revision).toBe(2);
  expect(() =>
    sources.replaceSource({ id: source.id, expectedRevision: 1, name: 'x.md', bytes: bytes('x') })
  ).toThrow(invalid);
  await settleSourceIngestion(app);
  expect(sources.exportRevision({ sourceId: source.id, revision: 1n }).bytes).toStrictEqual(
    bytes('# Title\n\nBody')
  );
  expect(sources.exportRevision({ sourceId: source.id, revision: 2n }).bytes).toStrictEqual(
    bytes('Second')
  );
  expect(sources.extractions({ sourceId: source.id, limit: 10 }).items).toHaveLength(2);
});

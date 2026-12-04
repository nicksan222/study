import {
  exactExtractionSchema,
  StudyError,
  materialDetailSchema,
  materialSummarySchema,
  materialVersionDetailSchema,
  defaultWorkspacePreferences,
  sourceSchema
} from '@study/contracts';
import type { test } from '@study/testing';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';

import { Providers } from '#client/app/providers.tsx';
import { createAppRouter } from '#client/app/router.ts';
import { authoredPage } from '#client/features/document-editing/test-support.ts';
import { configureRpcTransport } from '#client/lib/api/rpc.ts';
import type { StudyClient } from '#client/lib/api/testing.tsx';

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });

  return { promise, resolve };
}

export const importedSource = sourceSchema.parse({
  id: 7n,
  name: 'original.html',
  kind: 'web',
  mime: 'text/html',
  origin: 'web',
  projectId: null,
  projectName: null,
  sizeBytes: 3n,
  sha256: new Uint8Array(),
  uri: 'https://example.com',
  createdAt: 1n
});

export function learningVersion(id = 101n, owner = 41n, text = 'Historical extraction') {
  return materialVersionDetailSchema.parse({
    id,
    material_id: owner,
    number: id === 101n ? 1n : 2n,
    operation: 'original',
    creator: 'user',
    instruction: null,
    language: null,
    created_at: 1n,
    published_at: 1n,
    status: 'published',
    inputs: [],
    parents: [],
    kind: 'flashcards',
    content: { kind: 'flashcards', cards: [{ cardId: 1n, front: text, back: 'Answer' }] }
  });
}
/** Canonical snapshot fixture, independent of authored or learning identities. */

function exactDocument(id = 101n, text = 'Historical extraction') {
  const version = authoredPage(41n, text, id).version!;

  return { id: version.snapshotId, document: version.document };
}

function material(id = 41n) {
  const version = learningVersion(102n, id, `Current extraction ${id}`);

  return materialDetailSchema.parse({
    id,
    title: `Material ${id}`,
    kind: 'flashcards',
    created_at: 1n,
    updated_at: 1n,
    archived_at: null,
    projectIds: [],
    version,
    latestPublishedVersion: version,
    latestDraftVersion: null
  });
}

export function summary(id = 41n) {
  return materialSummarySchema.parse(material(id));
}

export function materialRpc({ vi }: Pick<test.unit.Context, 'vi'>) {
  return {
    'pages.count': vi.fn<StudyClient['pages.count']>().mockReturnValue(Promise.resolve(0n)),
    'materials.count': vi.fn<StudyClient['materials.count']>().mockReturnValue(Promise.resolve(1n)),
    'pages.create': vi.fn<StudyClient['pages.create']>(),
    'pages.list': vi
      .fn<StudyClient['pages.list']>()
      .mockReturnValue(Promise.resolve({ items: [], nextCursor: null })),
    'pages.get': vi.fn<StudyClient['pages.get']>().mockReturnValue(
      Promise.resolve({
        ...authoredPage(41n, 'Historical extraction', 101n),
        title: 'Material 41'
      })
    ),
    'pages.version': vi
      .fn<StudyClient['pages.version']>()
      .mockImplementation(({ id }) =>
        Promise.resolve(authoredPage(41n, 'Historical extraction', id).version!)
      ),
    'pages.versions': vi
      .fn<StudyClient['pages.versions']>()
      .mockReturnValue(Promise.resolve({ items: [], nextCursor: null })),
    'pages.updateMetadata': vi.fn<StudyClient['pages.updateMetadata']>(),
    'materials.activeMaterialGenerations': vi
      .fn<StudyClient['materials.activeMaterialGenerations']>()
      .mockReturnValue(Promise.resolve([])),
    'materials.list': vi
      .fn<StudyClient['materials.list']>()
      .mockReturnValue(Promise.resolve({ items: [summary()], nextCursor: null })),
    'materials.get': vi
      .fn<StudyClient['materials.get']>()
      .mockReturnValue(Promise.resolve(material())),
    'materials.version': vi
      .fn<StudyClient['materials.version']>()
      .mockImplementation(({ id }) =>
        Promise.resolve(
          learningVersion(id, 41n, id === 101n ? 'Historical extraction' : 'Current extraction 41')
        )
      ),
    'materials.deletion': vi
      .fn<StudyClient['materials.deletion']>()
      .mockRejectedValue(new StudyError('not_found', 'No deletion')),
    'materials.retryDeletion': vi.fn<StudyClient['materials.retryDeletion']>(),
    'system.search': vi
      .fn<StudyClient['system.search']>()
      .mockReturnValue(Promise.resolve({ hits: [] })),
    'materials.versions': vi
      .fn<StudyClient['materials.versions']>()
      .mockReturnValue(Promise.resolve({ items: [], nextCursor: null })),
    'materials.exportMaterialVersion': vi.fn<StudyClient['materials.exportMaterialVersion']>(),
    'settings.workspacePreferences': vi
      .fn<StudyClient['settings.workspacePreferences']>()
      .mockReturnValue(Promise.resolve(defaultWorkspacePreferences)),
    'sources.previewHistory': vi.fn<StudyClient['sources.previewHistory']>().mockReturnValue(
      Promise.resolve({
        sourceId: importedSource.id,
        name: importedSource.name,
        keepLatest: 1,
        token: 'a'.repeat(64),
        candidates: [],
        blockedSnapshotIds: [],
        semantics: 'retire_extractions_keep_original_revisions'
      })
    ),
    'sources.retireHistory': vi.fn<StudyClient['sources.retireHistory']>(),
    'sources.previewDeletion': vi.fn<StudyClient['sources.previewDeletion']>().mockReturnValue(
      Promise.resolve({
        sourceId: importedSource.id,
        name: importedSource.name,
        revisionCount: 1n,
        extractionCount: 1n,
        blockedBy: [],
        retainedCopies: 'authored_outputs_and_raw_note_records'
      })
    ),
    'sources.delete': vi.fn<StudyClient['sources.delete']>(),
    'sources.find': vi.fn<StudyClient['sources.find']>(),
    'sources.list': vi
      .fn<StudyClient['sources.list']>()
      .mockReturnValue(Promise.resolve({ items: [], next: null })),
    'sources.addLink': vi
      .fn<StudyClient['sources.addLink']>()
      .mockReturnValue(Promise.resolve(importedSource)),
    'sources.create': vi.fn<StudyClient['sources.create']>(),
    'sources.get': vi
      .fn<StudyClient['sources.get']>()
      .mockReturnValue(Promise.resolve(importedSource)),
    'sources.extractions': vi
      .fn<StudyClient['sources.extractions']>()
      .mockReturnValue(Promise.resolve({ items: [], next: null })),
    'sources.currentExtraction': vi.fn<StudyClient['sources.currentExtraction']>(),
    'sources.extraction': vi
      .fn<StudyClient['sources.extraction']>()
      .mockImplementation(({ sourceId, revision, snapshotId }) =>
        Promise.resolve(
          exactExtractionSchema.parse({
            sourceId,
            revision,
            snapshotId,
            name: importedSource.name,
            document: exactDocument(101n).document
          })
        )
      ),
    'sources.exportRevision': vi.fn<StudyClient['sources.exportRevision']>(),
    'sources.sourceExport': vi.fn<StudyClient['sources.sourceExport']>(),
    'projects.list': vi
      .fn<StudyClient['projects.list']>()
      .mockReturnValue(Promise.resolve({ items: [], next: null })),
    // Settings remains the production route; leave its unrelated appearance request pending.
    'settings.appSettings': vi.fn().mockReturnValue(new Promise<never>(() => {})),
    'themes.selectedTheme': vi.fn().mockReturnValue(new Promise<never>(() => {})),
    'settings.appearancePreferences': vi.fn().mockReturnValue(new Promise<never>(() => {}))
  };
}

export function mountLibraryRoute(
  {
    render,
    rpcHandlersTransport,
    vi
  }: Pick<test.unit.Context, 'render' | 'rpcHandlersTransport' | 'vi'>,
  initial = '/practice',
  rpc = materialRpc({ vi })
) {
  const harness = rpcHandlersTransport(rpc);

  configureRpcTransport(harness.transport);
  const history = createMemoryHistory({ initialEntries: [initial] });
  const router = createAppRouter(history);
  const view = render(
    <Providers transport={harness.transport}>
      <RouterProvider router={router} />
    </Providers>
  );

  return { ...view, rpc, notify: harness.notify, history, router };
}

export async function locationIs(
  { waitFor }: Pick<test.unit.Context, 'waitFor'>,
  router: ReturnType<typeof createAppRouter>,
  pathname: string
) {
  await waitFor(() => {
    if (router.state.location.pathname !== pathname || router.state.status !== 'idle') {
      throw new Error(`Waiting for ${pathname}`);
    }
  });
}

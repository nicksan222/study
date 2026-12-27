/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Imports what a real application wrote into an independent Study server.            │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Owns provider processes, SQLite state, RPC clients and provider logs.                  │
 * │ - Reads imported notes back as the client sees them.                                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Every resource belongs to one test and closes before directory removal.                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { StudyClient } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import { temporaryDirectory } from '@study/server/testing/support';

import { fs, path } from '#tooling/testing/integrations/filesystem';
import { pollUntil } from '#tooling/testing/observe';

type ProviderId = Parameters<StudyClient['integrations']['previewImport']>[0]['providerId'];

type Import = Awaited<ReturnType<StudyClient['integrations']['import']>>;

/** The folder that a provider's application wrote, and how to end that application. */
export interface ProviderExport {
  readonly folder: string;
  close?(): Promise<void>;
}

async function folderFiles(folder: string) {
  return Promise.all(
    (await fs.files(folder)).map(async (file) => ({
      path: file,
      content: new Uint8Array(await Bun.file(path.join(folder, file)).arrayBuffer()).toBase64()
    }))
  );
}

/** One application process, one export and one Study server, released in reverse order. */
export async function providerImport(
  provider: ProviderId,
  name: string,
  open: (directory: string) => Promise<ProviderExport>
) {
  await using stack = new AsyncDisposableStack();
  const directory = stack.use(await temporaryDirectory({ prefix: `study-${provider}-` }));

  // Diagnostics outlive the test directory so a failed run can be inspected afterwards.
  stack.defer(async () => {
    const log = Bun.file(path.join(directory.path, 'app.log'));

    if (await log.exists())
      await Bun.write(
        path.resolve('tooling/test-results/integrations', `${provider}-${name}.log`),
        log
      );
  });

  const exported = await open(directory.path);

  stack.defer(async () => exported.close?.());
  const app = await createTestApp({ databasePath: path.join(directory.path, 'study.sqlite') });

  stack.defer(() => app.close());
  const { client } = app;
  const preview = async () =>
    client.integrations.previewImport({
      providerId: provider,
      sourceKey: `${provider} test export`,
      files: await folderFiles(exported.folder)
    });
  const owned = stack.move();

  return {
    client,
    preview,
    import: async (excludedKeys: string[] = []) => {
      const { id } = await preview();

      await client.integrations.startImport({ id, excludedKeys });

      return pollUntil(
        () => client.integrations.import({ id }),
        (value) => value.status !== 'running',
        { attempts: 300, interval: 100, message: `The ${provider} import did not finish` }
      );
    },
    [Symbol.asyncDispose]: () => owned.disposeAsync()
  };
}

export function importedNote(result: Import, key: string) {
  const noteId = result.items.find((item) => item.key === key)?.noteId;

  if (!noteId) throw new Error(`${key} was not imported`);

  return noteId;
}

export const noteText = async (client: StudyClient, result: Import, key: string) =>
  (await client.notes.body({ noteId: importedNote(result, key) })).text;

/** The stored text of each file attached to a note, by name, without the exported note itself. */
export async function noteAttachments(client: StudyClient, result: Import, key: string) {
  const thread = await client.notes.thread({ noteId: importedNote(result, key), limit: 100 });
  const attached = new Set(
    thread.items.flatMap((message) => message.parts).map((part) => part.sourceId)
  );
  const original = key.split('/').at(-1);
  const { items } = await client.sources.list({ limit: 100 });

  return Object.fromEntries(
    await Promise.all(
      items
        .filter((source) => attached.has(source.id) && source.name !== original)
        .map(async ({ id, name }) => {
          const { bytes } = await client.sources.exportRevision({ sourceId: id, revision: 1n });

          return [name, new TextDecoder().decode(bytes)] as const;
        })
    )
  );
}

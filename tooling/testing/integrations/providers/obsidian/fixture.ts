/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Creates independent Obsidian vaults and Study services for each test.              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Owns provider processes, SQLite state, RPC clients and Obsidian logs.                  │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Every resource belongs to one test and closes before directory removal.                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import type { StudyClient } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import { temporaryDirectory } from '@study/server/testing/support';

import { path } from '#tooling/testing/integrations/filesystem';
import { pollUntil } from '#tooling/testing/observe';

import { readVault, startObsidian } from './driver.ts';

const vaultSetup = `(async () => {
    await app.vault.createFolder('Biology');
    await app.vault.createFolder('assets');
    await app.vault.create('Biology/Cells.md', '---\\ntitle: Cell biology\\ntags: [science]\\n---\\n# Cells\\n\\nSee [[DNA|genetic material]] and ![[assets/cell.svg]].');
    await app.vault.create('Biology/DNA.md', '# DNA\\n\\nDNA carries genetic information.');
    await app.vault.create('Empty.md', '');
    await app.vault.create('Excluded.md', '# Leave this note in Obsidian');
    await app.vault.create('assets/cell.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>');
    return app.vault.getMarkdownFiles().map(file => file.path).sort();
  })()`;

export interface ObsidianVault extends AsyncDisposable {
  readonly client: StudyClient;
  preview(): ReturnType<StudyClient['integrations']['previewImport']>;
  import(excludedKeys?: string[]): ReturnType<StudyClient['integrations']['import']>;
}

/** One vault, one Obsidian process and one application, released in reverse order. */
export async function obsidianVault(name: string): Promise<ObsidianVault> {
  await using stack = new AsyncDisposableStack();
  const directory = stack.use(await temporaryDirectory({ prefix: 'study-obsidian-' }));

  // Diagnostics outlive the vault directory so a failed run can be inspected afterwards.
  stack.defer(async () => {
    const source = Bun.file(path.join(directory.path, 'obsidian.log'));

    if (await source.exists())
      await Bun.write(path.resolve('tooling/test-results/integrations', `${name}.log`), source);
  });

  const obsidian = await startObsidian(directory.path);

  stack.defer(() => obsidian.close());
  await obsidian.evaluate(vaultSetup);

  const app = await createTestApp({ databasePath: path.join(directory.path, 'study.sqlite') });

  stack.defer(() => app.close());

  const files = await readVault(obsidian.vault);
  const source = { providerId: 'obsidian', sourceKey: 'Obsidian test vault', files } as const;
  const { client } = app;
  const owned = stack.move();

  return {
    client,
    preview: () => client.integrations.previewImport(source),
    import: async (excludedKeys = []) => {
      const preview = await client.integrations.previewImport(source);

      await client.integrations.startImport({ id: preview.id, excludedKeys });

      return pollUntil(
        () => client.integrations.import({ id: preview.id }),
        (value) => value.status !== 'running',
        { attempts: 300, interval: 100, message: 'The Obsidian import did not finish' }
      );
    },
    [Symbol.asyncDispose]: () => owned.disposeAsync()
  };
}

/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Opens a vault in an isolated Obsidian application.                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Starts the real application and creates vault fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The driver touches only its isolated profile and test owned vault directory.             │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { startElectron } from '#tooling/testing/integrations/electron';
import { fs, path } from '#tooling/testing/integrations/filesystem';
import { providerImport } from '#tooling/testing/integrations/provider-import';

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

const trustVault = `Array.from(document.querySelectorAll('button')).find(button => /trust author|trust.*vault|enter vault/i.test(button.textContent))?.click()`;

async function openVault(directory: string) {
  const vault = path.join(directory, 'vault');

  await fs.makeDirectory(path.join(vault, '.obsidian'));
  await fs.makeDirectory(path.join(directory, 'profile'));
  await Bun.write(
    path.join(directory, 'profile/obsidian.json'),
    JSON.stringify({ vaults: { studyE2E: { path: vault, ts: Date.now(), open: true } } })
  );
  await Bun.write(path.join(vault, '.obsidian/app.json'), '{}');
  const obsidian = await startElectron('obsidian', directory, {
    url: 'obsidian.md',
    async ready(evaluate) {
      const opened = await evaluate(
        'Boolean(window.app?.workspace?.layoutReady && window.app.vault.getName())'
      );

      if (opened !== true) await evaluate(trustVault);

      return opened === true;
    }
  });

  await obsidian.evaluate(vaultSetup);

  return { folder: vault, close: obsidian.close };
}

export const obsidianVault = (name: string) => providerImport('obsidian', name, openVault);

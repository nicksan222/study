/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exports a Markdown folder from an isolated Joplin application.                     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Runs the real terminal application to write notes and export them.                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The driver touches only its isolated profile and test owned export directory.            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { spawnScopedProcess } from '@study/server/testing/support';

import { fs, path } from '#tooling/testing/integrations/filesystem';
import { requireIntegrationContainer } from '#tooling/testing/integrations/guard';
import { providerImport } from '#tooling/testing/integrations/provider-import';

export type MarkdownExport = 'md' | 'md_frontmatter';

export const cellPicture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>';

async function exportNotes(directory: string, format: MarkdownExport) {
  const executable = await requireIntegrationContainer('markdown');
  const folder = path.join(directory, 'export');
  const picture = path.join(directory, 'cell.svg');
  let log = '';
  const joplin = async (...args: string[]) => {
    await using command = spawnScopedProcess({
      cmd: ['bun', '--bun', executable, '--profile', path.join(directory, 'profile'), ...args],
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe'
    });
    const [code, output, errors] = await Promise.all([
      command.exited,
      new Response(command.stdout).text(),
      new Response(command.stderr).text()
    ]);

    log += `$ joplin ${args.join(' ')}\n${output}${errors}\n`;
    await Bun.write(path.join(directory, 'app.log'), log);

    if (code !== 0) throw new Error(`joplin ${args[0]} failed: ${output}${errors}`);

    return output;
  };

  await fs.makeDirectory(folder);
  await Bun.write(picture, cellPicture);
  await joplin('mkbook', 'Biology');
  await joplin('use', 'Biology');
  await joplin('mknote', 'DNA');
  await joplin('set', 'DNA', 'body', 'Carries **genetic** information.');
  const [dna] = JSON.parse(await joplin('ls', '-f', 'json')) as { id: string }[];

  await joplin('mknote', 'Empty');
  await joplin('mknote', 'Cells: an overview?');
  await joplin(
    'set',
    'Cells: an overview?',
    'body',
    `See [genetic material](:/${dna!.id}).\n\n- [x] Read chapter one`
  );
  await joplin('attach', 'Cells: an overview?', picture);
  await joplin('tag', 'add', 'science', 'Cells: an overview?');
  await joplin('export', '--format', format, folder);

  return { folder };
}

export const markdownFolder = (format: MarkdownExport) =>
  providerImport('markdown', format, (directory) => exportNotes(directory, format));

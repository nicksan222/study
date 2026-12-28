/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Writes a graph with an isolated Logseq application.                                │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Starts the real application, opens an empty graph and fills it through the plugin API. │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The driver touches only its isolated profile and test owned graph directory.             │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { startElectron } from '#tooling/testing/integrations/electron';
import { fs, path } from '#tooling/testing/integrations/filesystem';
import { providerImport } from '#tooling/testing/integrations/provider-import';
import { pollUntil } from '#tooling/testing/observe';

export const cellPicture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>';

const graphSetup = `(async () => {
  const { api } = logseq;
  const page = (name, props = {}, options = {}) =>
    api.create_page(name, props, { redirect: false, createFirstBlock: false, ...options });

  await page('Biology/Cells', { tags: 'science' });
  await page('DNA');
  await page('Jan 31st, 2024', {}, { journal: true });
  await api.append_block_in_page('Biology/Cells', 'See [[DNA]] and [genetic material]([[DNA]])');
  const organelles = await api.append_block_in_page('Biology/Cells', 'Organelles');
  await api.insert_batch_block(
    organelles.uuid,
    [
      { content: 'Nucleus', children: [{ content: 'Holds [[Chromosomes]]' }] },
      { content: 'TODO Draw a cell' },
      { content: 'DONE Read chapter one' }
    ],
    { sibling: false }
  );
  await api.upsert_block_property(organelles.uuid, 'id', organelles.uuid);
  await api.append_block_in_page('Biology/Cells', '![cell.svg](../assets/cell.svg)');
  await api.append_block_in_page('DNA', 'Carries **genetic** information.');
  await api.append_block_in_page('DNA', '((' + organelles.uuid + '))');
  await api.append_block_in_page('Jan 31st, 2024', 'Revised [[Biology/Cells]] #exam');
})()`;

/**
 * Presses "Choose a folder" once Logseq has started. The button already shows while Logseq is still
 * restoring, but Logseq then opens its demo graph over any folder chosen that early.
 */
const chooseFolder = `if (!window.logseq?.api?.get_state_from_store?.('db/restoring?'))
  Array.from(document.querySelectorAll('*')).filter(element => element.textContent.trim().startsWith('Choose a folder')).at(-1)?.click()`;

/**
 * The folder of the open graph, once Logseq has read that graph's own settings. Before that it names
 * page files the way older graphs do.
 */
const openedGraph = `(async () => {
  const api = window.logseq?.api;
  const graph = await api?.get_current_graph?.();

  return graph && api.get_current_graph_configs('file/name-format') === 'triple-lowbar' ? graph.path : undefined;
})()`;

/** Every line the graph must reach on disk; Logseq saves pages shortly after they change. */
const saved = {
  'pages/Biology___Cells.md': ['id:: ', 'DONE Read chapter one', '../assets/cell.svg'],
  'pages/DNA.md': ['Carries **genetic** information.', '(('],
  'journals/2024_01_31.md': ['#exam']
};

async function graphSaved(graph: string) {
  const pages = await Promise.all(
    Object.entries(saved).map(async ([page, lines]) => {
      const file = Bun.file(path.join(graph, page));
      const text = (await file.exists()) ? await file.text() : '';

      return lines.every((line) => text.includes(line));
    })
  );

  return pages.every(Boolean);
}

async function openGraph(directory: string) {
  const graph = path.join(directory, 'graph');

  await fs.makeDirectory(path.join(graph, 'assets'));
  await Bun.write(path.join(graph, 'assets/cell.svg'), cellPicture);
  const logseq = await startElectron('logseq', directory, {
    url: 'electron.html',
    async ready(evaluate) {
      if ((await evaluate(openedGraph)) === graph) return true;

      // Logseq's own test hook answers the native folder dialog that a person would use.
      await evaluate(`window.__MOCKED_OPEN_DIR_PATH__ = ${JSON.stringify(graph)}; ${chooseFolder}`);

      return false;
    }
  });

  try {
    await logseq.evaluate(graphSetup);
    await pollUntil(() => graphSaved(graph), Boolean, {
      attempts: 150,
      interval: 200,
      message: 'Logseq did not save the graph'
    });
  } catch (error) {
    await logseq.close();

    throw error;
  }

  return { folder: graph, close: logseq.close };
}

export const logseqGraph = (name: string) => providerImport('logseq', name, openGraph);

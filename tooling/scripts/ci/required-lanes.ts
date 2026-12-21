/**
 * The `Test and build` gate: summarizes every CI lane and fails unless each one succeeded.
 * The ruleset requires this one check, so a missing, skipped or cancelled lane must fail too.
 *
 * Usage: `RESULTS='${{ toJSON(needs) }}' bun tooling/scripts/ci/required-lanes.ts`
 */
/* oxlint-disable study/environment -- CI runs this before `bun install`, so @study/env is not available yet. */
import { appendCommandFile } from './actions';

export const lanes: Readonly<Record<string, string>> = {
  hygiene: '🧹 Code hygiene',
  types: '🧩 Typecheck',
  client_unit: '🧪 Client unit tests',
  tooling_unit: '🧪 Tooling unit tests',
  server_tests: '⚙️ Server tests',
  recognition: '🎙️ Speech recognition',
  shared_tests: '📦 Shared package tests',
  database: '🗄️ Database',
  browser: '🌐 Browser journeys',
  materials_gallery: '🖼️ Materials review gallery',
  native: '🦀 Desktop & runtime',
  integrations: '🔌 Provider integrations',
  remote: '🌐 Remote services',
  landing: '🌍 Landing page',
  desktop_e2e: '🖥️ Desktop E2E',
  devcontainer: '🐳 Devcontainer'
};

const icons: Readonly<Record<string, string>> = {
  success: '✅',
  failure: '❌',
  cancelled: '🚫',
  skipped: '⏭️'
};

type Results = Readonly<Record<string, { result: string }>>;

export function summarize(results: Results): { summary: string; passed: boolean } {
  const rows = Object.keys(lanes).map((lane) => {
    const result = results[lane]?.result ?? 'missing';

    return `| ${lanes[lane]} | ${icons[result] ?? '❔'} ${result} |`;
  });
  const unknown = Object.keys(results).filter((lane) => !(lane in lanes));
  const passed =
    unknown.length === 0 && Object.keys(lanes).every((lane) => results[lane]?.result === 'success');

  return {
    summary: [
      '## 🏁 Study CI',
      '',
      '| Check | Result |',
      '| :--- | :--- |',
      ...rows,
      ...unknown.map((lane) => `| ${lane} | ❔ not listed in required-lanes.ts |`),
      ''
    ].join('\n'),
    passed
  };
}

if (import.meta.main) {
  const { summary, passed } = summarize(JSON.parse(Bun.env.RESULTS ?? '{}'));

  await appendCommandFile(Bun.env.GITHUB_STEP_SUMMARY, summary);

  if (!passed) process.exitCode = 1;
}

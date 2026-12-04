/**
 * Paths the application layout rules do not cover yet. Each entry is deleted together with
 * the files it names; nothing new may be added here.
 */
export const pendingRemoval = {
  /** Excluded from linting entirely. */
  files: [
    'apps/server/src/{features,platform,runtime,client}/**',
    'apps/server/test/*.test.ts',
    'apps/server/test/{rpc,server}/**',
    'apps/server/test/testing/accounts.ts',
    'apps/server/test/testing/agent-environment.ts',
    'apps/server/test/testing/automatic-fixture-scenario.ts',
    'apps/server/test/testing/automatic-fixture.config.ts',
    'apps/server/test/testing/chatgpt-releases.ts',
    'apps/server/test/testing/database-owner-child.ts',
    'apps/server/test/testing/environment.d.ts',
    'apps/server/test/testing/feature-host.ts',
    'apps/server/test/testing/fixture.test.ts',
    'apps/server/test/testing/fixture.ts',
    'apps/server/test/testing/generation-expectations.ts',
    'apps/server/test/testing/live-queries.ts',
    'apps/server/test/testing/managed-backups.ts',
    'apps/server/test/testing/material-deletion.ts',
    'apps/server/test/testing/material-history.ts',
    'apps/server/test/testing/material-output.ts',
    'apps/server/test/testing/material-rpc.ts',
    'apps/server/test/testing/note-deletion.ts',
    'apps/server/test/testing/note-workspace.ts',
    'apps/server/test/testing/official-crash-runner.ts',
    'apps/server/test/testing/page-document.ts',
    'apps/server/test/testing/page-evidence.ts',
    'apps/server/test/testing/page-transform.test.ts',
    'apps/server/test/testing/page-transform.ts',
    'apps/server/test/testing/progress.ts',
    'apps/server/test/testing/projects.ts',
    'apps/server/test/testing/publication.ts',
    'apps/server/test/testing/quizzes.ts',
    'apps/server/test/testing/responses.ts',
    'apps/server/test/testing/scenarios.test.ts',
    'apps/server/test/testing/scenarios.ts',
    'apps/server/test/testing/scenarios.types.ts',
    'apps/server/test/testing/section-titles.ts',
    'apps/server/test/testing/setup.ts',
    'apps/server/test/testing/source.ts',
    'apps/server/test/testing/study-materials.ts',
    'apps/server/test/testing/voice.test.ts',
    'apps/server/test/testing/voice.ts',
    'apps/server/test/testing/workflow-admission.ts',
    'apps/server/test/testing/workflow-engine.ts',
    'packages/contracts/src/ai/**',
    'packages/contracts/src/search/**',
    'packages/contracts/src/notes/assistant-context-budget.ts',
    'packages/contracts/src/notes/can-convert-message.{spec,test}.ts',
    'packages/contracts/src/notes/can-convert-message.ts',
    'packages/contracts/src/notes/notebook-body.ts',
    'packages/contracts/src/notes/selection-reference-key.ts',
    'packages/contracts/src/pages/{editing,evidence,rpc,schemas,transform,types}.ts',
    'packages/contracts/src/sources/{capabilities,citations,conversion,document,preview,rpc,schemas,sniff}.ts',
    'packages/contracts/src/themes/keys.ts',
    'packages/contracts/src/*/{rpc,schemas,types}.ts'
  ],
  /** Client modules that still call the server without #client/lib/api. */
  clientCallSites: [
    'apps/client/src/lib/effect/**',
    'apps/client/src/lib/study-client/**'
  ]
} as const;

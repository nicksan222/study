import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('server files sit at the root, in core or in a feature folder with their role suffix', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'server-layout', {
    'packages/server/src/main.ts': 'export {};',
    'packages/server/src/app.module.ts': 'export {};',
    'packages/server/src/api/index.ts': 'export {};',
    'packages/server/src/api/ai/shared.ts': 'export {};',
    'packages/server/src/core/core.module.ts': 'export {};',
    'packages/server/src/core/database/database.service.ts': 'export {};',
    'packages/server/src/core/database/database.service.types.ts': 'export interface Row {}',
    'packages/server/src/core/rpc/contract.decorator.ts': 'export {};',
    'packages/server/src/notes/notes.module.ts': 'export {};',
    'packages/server/src/notes/notes.contract.ts': 'export {};',
    'packages/server/src/notes/wrong-name.contract.ts': 'export {};',
    'packages/server/src/notes/dto/create-note.dto.ts': 'export {};',
    'packages/server/src/notes/dto/create-note.dto.spec.ts': 'export {};',
    'packages/server/src/notes/dto/misplaced.service.ts': 'export {};',
    'packages/server/src/notes/entities/note.entity.ts': 'export {};',
    'packages/server/src/notes/assistant/dto/tool-input.dto.ts': 'export {};',
    'packages/server/src/notes/support/note-content.shared.ts': 'export {};',
    'packages/server/src/settings/themes/themes.contract.ts': 'export {};',
    'packages/server/src/notes/errors.ts': 'export function noteNotFound() {}',
    'packages/server/src/notes/notes.repository.ts': 'export {};',
    'packages/server/src/notes/notes.service.spec.ts': 'export {};',
    'packages/server/src/notes/note-assistant.controller.ts': 'export {};',
    'packages/server/src/notes/note-titles.service.ts': 'export {};',
    'packages/server/src/notes/note-input.pipe.ts': 'export {};',
    'packages/server/src/notes/note-context.repository.ts': 'export {};',
    'packages/server/src/notes/support/excerpt.ts': 'export {};',
    'packages/server/src/notes/agents/note-reply.agent.ts': 'export {};',
    'packages/server/src/notes/workflows/support/retry-budget.ts': 'export {};',
    'packages/server/src/notes/assistant/note-assistant.module.ts': 'export {};',
    'packages/server/src/notes/assistant/assistant-tool.interceptor.spec.ts': 'export {};',
    'packages/server/src/notes/assistant/assistant-scope.guard.ts': 'export {};',
    'packages/server/src/notes/assistant/assistant-error.filter.ts': 'export {};',
    'packages/server/src/notes/assistant/assistant-request.middleware.ts': 'export {};',
    'packages/server/src/notes/assistant/note-assistant.service.types.ts':
      'export type Text = string;',
    'packages/server/src/notes/assistant/agents/notebook.agent.spec.ts': 'export {};',
    'packages/server/src/notes/replies/reply-capture.repository.ts': 'interface Capture {}',
    'packages/server/src/notes/agents/misplaced.service.ts': 'export {};',
    'packages/server/src/sources/decoders/pdf.decoder.ts': 'export {};',
    'packages/server/src/notes/notes.controller.spec.ts': 'export {};',
    'packages/server/src/notes/notes.service.e2e-spec.ts': 'export {};',
    'packages/server/test/notes.e2e-spec.ts': 'export {};',
    'packages/server/test/app.spec.ts': 'export {};',
    'packages/server/test/testing/create-test-app.ts': 'export {};',
    'packages/server/test/testing/database-testing.module.ts': 'export {};',
    'packages/server/test/database/database.fixture.ts': 'export {};',
    'packages/server/test/testing/control/router.ts': 'export {};',
    'packages/server/test/testing/support/index.ts': 'export {};',
    'packages/server/test/testing/support/resources.spec.ts': 'export {};',
    'packages/server/test/testing/web-site.stub.ts': 'export {};',
    'packages/server/test/testing/WebSite.stub.ts': 'export {};',
    'packages/server/src/settings/strategies/platform.stub.ts': 'export {};',
    'packages/server/src/platform.stub.ts': 'export {};',
    'packages/server/src/helpers.ts': 'export {};',
    'packages/server/src/core/clock.ts': 'export {};',
    'packages/server/src/notes/helpers.ts': 'export {};',
    'packages/server/src/notes/create-note.procedure.ts': 'export {};',
    'packages/server/src/notes/agents/reply.ts': 'export {};',
    'packages/server/src/glossary/glossary.service.ts': 'export {};',
    'packages/server/src/glossary/wrong-name.module.ts': 'export {};',
    'packages/server/test/main.test.ts': 'export {};'
  });

  expect(paths).toEqual([
    'packages/server/src/core/clock.ts',
    'packages/server/src/glossary/wrong-name.module.ts',
    'packages/server/src/helpers.ts',
    'packages/server/src/notes/agents/misplaced.service.ts',
    'packages/server/src/notes/agents/reply.ts',
    'packages/server/src/notes/create-note.procedure.ts',
    'packages/server/src/notes/dto/misplaced.service.ts',
    'packages/server/src/notes/helpers.ts',
    'packages/server/src/notes/notes.service.e2e-spec.ts',
    'packages/server/src/notes/replies/reply-capture.repository.ts',
    'packages/server/src/notes/wrong-name.contract.ts',
    'packages/server/src/platform.stub.ts',
    'packages/server/test/main.test.ts',
    'packages/server/test/notes.e2e-spec.ts',
    'packages/server/test/testing/WebSite.stub.ts'
  ]);
});

import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('server files sit at the root, in core or in a feature folder with their role suffix', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'server-layout', {
    'apps/server/src/main.ts': 'export {};',
    'apps/server/src/app.module.ts': 'export {};',
    'apps/server/src/api/index.ts': 'export {};',
    'apps/server/src/api/ai/shared.ts': 'export {};',
    'apps/server/src/core/core.module.ts': 'export {};',
    'apps/server/src/core/database/database.service.ts': 'export {};',
    'apps/server/src/core/database/database.service.types.ts': 'export interface Row {}',
    'apps/server/src/core/rpc/contract.decorator.ts': 'export {};',
    'apps/server/src/notes/notes.module.ts': 'export {};',
    'apps/server/src/notes/notes.contract.ts': 'export {};',
    'apps/server/src/notes/wrong-name.contract.ts': 'export {};',
    'apps/server/src/notes/dto/create-note.dto.ts': 'export {};',
    'apps/server/src/notes/dto/create-note.dto.spec.ts': 'export {};',
    'apps/server/src/notes/dto/misplaced.service.ts': 'export {};',
    'apps/server/src/notes/entities/note.entity.ts': 'export {};',
    'apps/server/src/notes/assistant/dto/tool-input.dto.ts': 'export {};',
    'apps/server/src/notes/support/note-content.shared.ts': 'export {};',
    'apps/server/src/settings/themes/themes.contract.ts': 'export {};',
    'apps/server/src/notes/errors.ts': 'export function noteNotFound() {}',
    'apps/server/src/notes/notes.repository.ts': 'export {};',
    'apps/server/src/notes/notes.service.spec.ts': 'export {};',
    'apps/server/src/notes/note-assistant.controller.ts': 'export {};',
    'apps/server/src/notes/note-titles.service.ts': 'export {};',
    'apps/server/src/notes/note-input.pipe.ts': 'export {};',
    'apps/server/src/notes/note-context.repository.ts': 'export {};',
    'apps/server/src/notes/support/excerpt.ts': 'export {};',
    'apps/server/src/notes/agents/note-reply.agent.ts': 'export {};',
    'apps/server/src/notes/workflows/support/retry-budget.ts': 'export {};',
    'apps/server/src/notes/assistant/note-assistant.module.ts': 'export {};',
    'apps/server/src/notes/assistant/assistant-tool.interceptor.spec.ts': 'export {};',
    'apps/server/src/notes/assistant/assistant-scope.guard.ts': 'export {};',
    'apps/server/src/notes/assistant/assistant-error.filter.ts': 'export {};',
    'apps/server/src/notes/assistant/assistant-request.middleware.ts': 'export {};',
    'apps/server/src/notes/assistant/note-assistant.service.types.ts': 'export type Text = string;',
    'apps/server/src/notes/assistant/agents/notebook.agent.spec.ts': 'export {};',
    'apps/server/src/notes/replies/reply-capture.repository.ts': 'interface Capture {}',
    'apps/server/src/notes/agents/misplaced.service.ts': 'export {};',
    'apps/server/src/sources/decoders/pdf.decoder.ts': 'export {};',
    'apps/server/src/notes/notes.controller.spec.ts': 'export {};',
    'apps/server/src/notes/notes.service.e2e-spec.ts': 'export {};',
    'apps/server/test/notes.e2e-spec.ts': 'export {};',
    'apps/server/test/app.spec.ts': 'export {};',
    'apps/server/test/testing/create-test-app.ts': 'export {};',
    'apps/server/test/testing/database-testing.module.ts': 'export {};',
    'apps/server/test/database/database.fixture.ts': 'export {};',
    'apps/server/test/testing/control/router.ts': 'export {};',
    'apps/server/test/testing/support/index.ts': 'export {};',
    'apps/server/test/testing/support/resources.spec.ts': 'export {};',
    'apps/server/src/helpers.ts': 'export {};',
    'apps/server/src/core/clock.ts': 'export {};',
    'apps/server/src/notes/helpers.ts': 'export {};',
    'apps/server/src/notes/create-note.procedure.ts': 'export {};',
    'apps/server/src/notes/agents/reply.ts': 'export {};',
    'apps/server/src/glossary/glossary.service.ts': 'export {};',
    'apps/server/src/glossary/wrong-name.module.ts': 'export {};',
    'apps/server/test/main.test.ts': 'export {};'
  });

  expect(paths).toEqual([
    'apps/server/src/core/clock.ts',
    'apps/server/src/glossary/wrong-name.module.ts',
    'apps/server/src/helpers.ts',
    'apps/server/src/notes/agents/misplaced.service.ts',
    'apps/server/src/notes/agents/reply.ts',
    'apps/server/src/notes/create-note.procedure.ts',
    'apps/server/src/notes/dto/misplaced.service.ts',
    'apps/server/src/notes/helpers.ts',
    'apps/server/src/notes/notes.service.e2e-spec.ts',
    'apps/server/src/notes/replies/reply-capture.repository.ts',
    'apps/server/src/notes/wrong-name.contract.ts',
    'apps/server/test/main.test.ts',
    'apps/server/test/notes.e2e-spec.ts'
  ]);
});

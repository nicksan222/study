import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('server modules keep feature, persistence and package edges on the allowed layout', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'server-dependencies',
    {
      'packages/server/src/notes/overview.service.ts': `import type { Transaction } from '../core/database/database.service.ts';
export function rows(tx: Transaction) { return tx.orm.select().from(notes).all(); }`,
      'packages/server/src/notes/notes.service.ts': `import { ProjectsService } from '../projects/projects.service.ts';
import type { SpeechAsset } from '../core/speech/voice-models.ts';
import { impactToken } from '../core/database/impact-token.ts';
import { ProjectsModule } from '../projects/projects.module.ts';
import { ProjectAccessService } from '../projects/projects.module.ts';
import { ProjectsRepository } from '../projects/projects.repository.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { eq } from 'drizzle-orm';
import { notes } from '#server/notes';
import { Contract } from '../core/rpc/contract.decorator.ts';
import { classify } from '../core/errors/classify-error.ts';
export const edges = [ProjectsService, ProjectsModule, ProjectsRepository, DatabaseService, eq, notes, Contract, classify];`,
      'packages/server/src/notes/summarise.workflow.ts': `import { StartsOn } from '../core/outbox/outbox.decorators.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { Agent } from '../core/ai/agent.base.ts';
import { ToolGuide } from '../core/ai/tools/tool-guide.decorator.ts';
import { AGENT_INVOCATIONS } from '../core/ai/agent-invocations.tokens.ts';
import { RequiresAccount } from '../core/ai/requires-account.guard.ts';
import { AiCoreModule } from '../core/ai/ai.module.ts';
import { WebSearchTool } from '../core/ai/tools/web-search.tool.ts';
import { AgentToolInterceptor } from '../core/ai/tools/agent-tool.interceptor.ts';
export const edges = [StartsOn, OutboxService, Agent, ToolGuide, AGENT_INVOCATIONS, RequiresAccount, AiCoreModule, AgentToolInterceptor];`,
      'packages/server/src/notes/notes.repository.ts': `import { eq } from 'drizzle-orm';
import { NotesService } from './notes.service.ts';
import { notes } from '../core/database/index.ts';
export const edges = [eq, notes];`,
      'packages/server/src/notes/notes.repository.types.ts': `import type { notes } from '../core/database/index.ts';
import { eq } from 'drizzle-orm';
export type Row = typeof notes.$inferSelect;
export const invalid = eq;`,
      'packages/server/src/notes/notes.controller.ts': `import { NotesRepository } from './notes.repository.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { NoteInputPipe } from './note-input.pipe.ts';
export const edges = [NotesRepository, ProjectsService, NoteInputPipe];`,
      'packages/server/src/core/database/database.service.ts': `import { sql } from './index.ts';
export const edges = [sql];`,
      'packages/server/src/core/workflows/sqlite-workflow.store.ts': `import { sql } from '../database/index.ts';
export const edges = [sql];`,
      'packages/server/src/core/live/live.gateway.ts': `import { NotesService } from '../../notes/notes.service.ts';
export const edges = [NotesService];`,
      'packages/server/src/notes/notes.service.spec.ts': `import { sql } from '../core/database/index.ts';
import { AppModule } from '../app.module.ts';
export const edges = [sql, AppModule];`,
      'packages/server/src/notes/bootstrap.spec.ts': `import { serve } from '../bootstrap.ts';
export const edge = serve;`,
      'packages/server/src/notes/production.module.ts': `import { AppModule } from '../app.module.ts';
export const edge = AppModule;`
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => `${filename.split('/packages/server/src/')[1]}: ${message}`)
      .sort()
  ).toEqual([
    'core/live/live.gateway.ts: Core modules never depend on a feature.',
    'notes/bootstrap.spec.ts: Core and feature modules never depend on application bootstrap files.',
    'notes/notes.controller.ts: Controllers call their service and never import a repository.',
    'notes/notes.controller.ts: Controllers import their feature services and pipes, or core transport providers.',
    'notes/notes.repository.ts: Repositories do not depend on feature services.',
    'notes/notes.repository.types.ts: Drizzle queries belong in repositories, core stores and core/database.',
    'notes/notes.service.ts: Drizzle queries belong in repositories, core stores and core/database.',
    'notes/notes.service.ts: Features import core only through its exported providers and modules.',
    'notes/notes.service.ts: Import the projects feature only through projects.service.ts or projects.module.ts.',
    'notes/notes.service.ts: Nest modules are imported by other modules.',
    'notes/notes.service.ts: Use relative server imports or an extensionless #core import.',
    'notes/overview.service.ts: Drizzle queries belong in repositories, core stores and core/database.',
    'notes/production.module.ts: Core and feature modules never depend on application bootstrap files.',
    'notes/summarise.workflow.ts: Features import core only through its exported providers and modules.',
    'notes/summarise.workflow.ts: Nest modules are imported by other modules.'
  ]);
});

test('Core aliases obey the same role and database edges as relative imports', async ({
  assert,
  expect
}) => {
  const diagnostics = await lintRule(
    { assert },
    'server-dependencies',
    {
      'packages/server/src/notes/notes.module.ts': `import { CoreModule } from '#core';
import { AiCoreModule } from '#core/ai';`,
      'packages/server/src/notes/notes.controller.ts': `import { RequiresAccount } from '#core/ai/requires-account.guard';
import { AgentRunner } from '#core/ai';
import type { ProjectIdInput } from '../projects/dto/project-inputs.dto.ts';`,
      'packages/server/src/notes/notes.service.ts': `import { AgentRunner } from '#core/ai';
import { AiCoreModule } from '#core/ai';
import { CoreModule } from '#core';
import { AiCoreModule as ConcreteModule } from '#core/ai/ai.module';
import { sql } from '#core/database/index';
import { classifyError } from '#core/errors/classify-error';
import { ProjectsService } from '#core/../projects/projects.service';
import { Clock } from '#core/clock/clock.service.ts';
import * as ai from '#core/ai';
import type { Transaction } from '#core/database/database.service';
export function rows(tx: Transaction) { return tx.orm.select().from(notes).all(); }
export const core = import('#core');`,
      'packages/server/src/notes/notes.repository.ts': `import { notes } from '#core/database/index';`,
      'packages/server/src/notes/notes.repository.types.ts': `import type { notes } from '#core/database/index';
export type Row = typeof notes.$inferSelect;`
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => `${filename.split('/packages/server/src/')[1]}: ${message}`)
      .sort()
  ).toEqual([
    'notes/notes.controller.ts: Controllers import their feature services and pipes, or core transport providers.',
    'notes/notes.service.ts: Drizzle queries belong in repositories, core stores and core/database.',
    'notes/notes.service.ts: Drizzle queries belong in repositories, core stores and core/database.',
    'notes/notes.service.ts: Features import core only through its exported providers and modules.',
    'notes/notes.service.ts: Nest modules are imported by other modules.',
    'notes/notes.service.ts: Nest modules are imported by other modules.',
    'notes/notes.service.ts: Nest modules are imported by other modules.',
    'notes/notes.service.ts: Nest modules are imported by other modules.',
    'notes/notes.service.ts: Nest modules are imported by other modules.',
    'notes/notes.service.ts: Use relative server imports or an extensionless #core import.',
    'notes/notes.service.ts: Use relative server imports or an extensionless #core import.'
  ]);
});

import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'server modules keep feature, persistence and package edges on the allowed layout',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'server-dependencies',
      {
        'apps/server/src/notes/notes.service.ts': `import { ProjectsService } from '../projects/projects.service.ts';
import { ProjectsModule } from '../projects/projects.module.ts';
import { AppModule } from '../app.module.ts';
import { ProjectsRepository } from '../projects/projects.repository.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { eq } from 'drizzle-orm';
import { notes } from '#server/notes';
import { Contract } from '../core/rpc/contract.decorator.ts';
import { classify } from '../core/errors/classify-error.ts';
export const edges = [ProjectsService, ProjectsModule, ProjectsRepository, DatabaseService, AppModule, eq, notes, Contract, classify];`,
        'apps/server/src/notes/workflows/summarise.workflow.ts': `import { StartsOn } from '../../core/outbox/outbox.decorators.ts';
import { OutboxService } from '../../core/outbox/outbox.service.ts';
import { Agent } from '../../core/ai/agent.base.ts';
import { AgentTool } from '../../core/ai/tools/agent-tool.decorator.ts';
import { AGENT_INVOCATIONS } from '../../core/ai/agent-invocations.tokens.ts';
import { RequiresAccount } from '../../core/ai/requires-account.guard.ts';
import { ZodValidationPipe } from '../../core/validation/zod-validation.pipe.ts';
import { AiCoreModule } from '../../core/ai/ai.module.ts';
import { AgentToolInterceptor } from '../../core/ai/tools/agent-tool.interceptor.ts';
import { WebSearchTool } from '../../core/ai/tools/web-search.tool.ts';
import { outcome } from '../../core/workflows/step-outcome.ts';
import type { SpeechAsset } from '../../core/speech/voice-models.ts';
export type Asset = SpeechAsset;
export const edges = [StartsOn, OutboxService, Agent, AgentTool, AGENT_INVOCATIONS, RequiresAccount, ZodValidationPipe, AiCoreModule, AgentToolInterceptor, WebSearchTool, outcome];`,
        'apps/server/src/notes/notes.module.ts': `import { ProjectsModule } from '../projects/projects.module.ts';
export const edges = [ProjectsModule];`,
        'apps/server/src/notes/notes.repository.ts': `import { eq } from 'drizzle-orm';
import { notes } from '@study/db';
import { ProjectsService } from '../projects/projects.service.ts';
import { NotesService } from './notes.service.ts';
export const edges = [eq, notes, ProjectsService, NotesService];`,
        'apps/server/src/notes/notes.controller.ts': `import { NotesRepository } from './notes.repository.ts';
import { NoteAgent } from './agents/example.agent.ts';
import { NotesService } from './notes.service.ts';
import { RequiresAccount } from '../core/ai/requires-account.guard.ts';
export const edges = [NotesRepository, NoteAgent, NotesService, RequiresAccount];`,
        'apps/server/src/core/database/database.service.ts': `import { sql } from '@study/db';
export const edges = [sql];`,
        'apps/server/src/core/workflows/sqlite-workflow.repository.ts': `import { sql } from '@study/db';
export const edges = [sql];`,
        'apps/server/src/core/live/live.gateway.ts': `import { NotesService } from '../../notes/notes.service.ts';
export const edges = [NotesService];`,
        'apps/server/src/notes/notes.service.spec.ts': `import { sql } from '@study/db';
export const edges = [sql];`
      },
      true
    );

    expect(
      diagnostics
        .map(({ filename, message }) => `${filename.split('/apps/server/src/')[1]}: ${message}`)
        .sort()
    ).toEqual([
      'core/live/live.gateway.ts: Core modules never depend on a feature.',
      'notes/notes.controller.ts: Controllers import their feature service and core transport providers.',
      'notes/notes.controller.ts: Controllers import their feature service and core transport providers.',
      'notes/notes.repository.ts: Repositories do not depend on feature services.',
      'notes/notes.repository.ts: Repositories do not depend on feature services.',
      'notes/notes.service.ts: Application composition is imported only by the server entry point.',
      'notes/notes.service.ts: Features import core only through its exported providers and modules.',
      'notes/notes.service.ts: Import the projects feature only through projects.service.ts or projects.module.ts.',
      'notes/notes.service.ts: Nest modules are imported by other modules.',
      'notes/notes.service.ts: Only feature repositories and core persistence infrastructure touch Drizzle and the database package.',
      'notes/notes.service.ts: Server modules use relative imports so injected classes keep runtime metadata.',
      'notes/workflows/summarise.workflow.ts: Features import core only through its exported providers and modules.',
      'notes/workflows/summarise.workflow.ts: Nest modules are imported by other modules.'
    ]);
  }
);

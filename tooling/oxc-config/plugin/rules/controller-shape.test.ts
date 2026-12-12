import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('feature controllers inject their own service and leave failures to the filter', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'controller-shape',
    {
      'packages/server/src/notes/notes.controller.ts': `import { Controller, Inject } from '@nestjs/common';
import { NotesService } from './notes.service.ts';
@Controller()
export class NotesController {
  constructor(private readonly notes: NotesService) {}
  list() { return this.notes.list(); }
}`,
      'packages/server/src/auth/auth.controller.ts': `import { Contract } from '../core/rpc/contract.decorator.ts';
import { AuthService } from './auth.service.ts';
import { SessionsService } from './sessions/sessions.service.ts';
@Contract('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: SessionsService) {}
  session() { return this.sessions.current(); }
  list() { return this.auth.list(); }
  update() { if (this.auth.ready()) this.auth.update(); }
}`,
      'packages/server/src/pages/pages.controller.ts': `import { Controller, Inject } from '@nestjs/common';
import { DatabaseService } from '../core/database/database.service.ts';
import { NotesService } from '../notes/notes.service.ts';
import { PagesService } from './pages.service.ts';
@Controller()
export class PagesController {
  constructor(
    private readonly pages: PagesService,
    private readonly database: DatabaseService,
    private readonly notes: NotesService,
    @Inject('token') private readonly token: PagesService
  ) {}
  list() {
    try { return this.pages.list(); } catch { return []; }
  }
}`,
      'packages/server/src/projects/projects.controller.ts': `import type { ProjectsService } from './projects.service.ts';
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}
}`,
      'packages/server/src/core/rpc/rpc.controller.ts': `import { RpcRouterService } from './rpc-router.service.ts';
export class RpcController {
  constructor(private readonly router: RpcRouterService) {}
  handle() { try { return this.router.handle(); } catch { return null; } }
}`
    },
    true
  );

  expect(
    diagnostics.map(({ filename, message }) => `${filename.split('/').at(-1)}: ${message}`).sort()
  ).toEqual([
    'auth.controller.ts: A contract controller method delegates directly to its feature service.',
    'pages.controller.ts: Controllers inject services owned by the pages feature.',
    'pages.controller.ts: Controllers inject services owned by the pages feature.',
    'pages.controller.ts: Controllers inject services owned by the pages feature.',
    'pages.controller.ts: Controllers let failures reach the exception filter; do not use try.',
    'projects.controller.ts: Controllers inject services owned by the projects feature.'
  ]);
});

import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'feature controllers inject their own service and leave failures to the filter',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'controller-shape',
      {
        'apps/server/src/notes/notes.controller.ts': `import { Controller, Inject } from '@nestjs/common';
import { NotesService } from './notes.service.ts';
@Controller()
export class NotesController {
  constructor(private readonly notes: NotesService) {}
  list() { return this.notes.list(); }
}`,
        'apps/server/src/pages/pages.controller.ts': `import { Controller, Inject } from '@nestjs/common';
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
        'apps/server/src/projects/projects.controller.ts': `import type { ProjectsService } from './projects.service.ts';
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}
}`,
        'apps/server/src/core/rpc/rpc.controller.ts': `import { RpcRouterService } from './rpc-router.service.ts';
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
      'pages.controller.ts: A feature controller injects at most one service.',
      'pages.controller.ts: Controllers inject only pages.service.ts from their own feature.',
      'pages.controller.ts: Controllers inject only pages.service.ts from their own feature.',
      'pages.controller.ts: Controllers inject only pages.service.ts from their own feature.',
      'pages.controller.ts: Controllers let failures reach the exception filter; do not use try.',
      'projects.controller.ts: Controllers inject only projects.service.ts from their own feature.'
    ]);
  }
);

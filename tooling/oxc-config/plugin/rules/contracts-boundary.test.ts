import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'contracts keep the per-feature layout and import nothing server-side',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'contracts-boundary',
      {
        'packages/contracts/src/ai/page-transform.ts': "import { z } from 'zod';",
        'packages/contracts/src/search/targets.ts': 'export {};',
        'packages/contracts/src/ids.ts': "import { z } from 'zod';\nexport const id = z.string();",
        'packages/contracts/src/notes/notes.contract.ts': `import { oc } from '@orpc/contract';
import { noteSchema } from './entities/note.entity.ts';
import { id } from '../ids.ts';
export const notes = [oc, noteSchema, id];`,
        'packages/contracts/src/notes/entities/note.entity.ts': 'export const noteSchema = 1;',
        'packages/contracts/src/notes/dto/create-note.dto.ts': 'export const createNote = 1;',
        'packages/contracts/src/notes/dto/create-note.dto.spec.ts': 'export {};',
        'packages/contracts/src/themes/theme-keys.ts': 'export const keys = 1;',
        'packages/contracts/src/notes/dto/createNote.ts': 'export const createNote = 1;',
        'packages/contracts/src/notes/entities/note.ts': 'export const note = 1;',
        'packages/contracts/src/glossary/glossary.contract.ts': 'export const glossary = 1;',
        'packages/contracts/src/glossary/wrong.contract.ts': 'export {};',
        'packages/contracts/src/projects/entities/project.entity.ts': `import { ProjectsService } from '@study/server';
import { eq } from 'drizzle-orm';
import { Injectable } from '@nestjs/common';
import { file } from 'bun';
import { names } from '../../../../localization/src/index.ts';
export const project = [ProjectsService, eq, Injectable, file, names];`
      },
      true
    );

    expect(
      diagnostics
        .map(
          ({ filename, message }) => `${filename.split('/packages/contracts/src/')[1]}: ${message}`
        )
        .sort()
    ).toEqual([
      ...['glossary/wrong.contract.ts', 'notes/dto/createNote.ts', 'notes/entities/note.ts'].map(
        (path) =>
          `${path}: Contract files are <feature>/<feature>.contract.ts, kebab-case helpers, ` +
          '<feature>/dto/*.dto.ts or <feature>/entities/*.entity.ts; shared modules sit at ' +
          'the package root or in ai/ and search/.'
      ),
      'projects/entities/project.entity.ts: Contracts import only their own modules and browser-safe packages.',
      ...Array.from(
        { length: 4 },
        () =>
          'projects/entities/project.entity.ts: Contracts stay browser-safe and import nothing from the server side.'
      )
    ]);
  }
);

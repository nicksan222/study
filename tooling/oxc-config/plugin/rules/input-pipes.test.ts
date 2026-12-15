import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintFiles, lintRule } from '../test/utils.ts';

const pipe = `
  import type { PipeTransform } from '@nestjs/common';
  export type LinkInput = { url: string };
  export class LinkInputPipe implements PipeTransform<LinkInput, LinkInput> {
    transform(input: LinkInput) { return input; }
  }
`;

test('request input flows through @Input, pipes from pipes/ and typed services', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule(
    { assert },
    'input-pipes',
    {
      'packages/server/src/sources/pipes/link-input.pipe.ts': pipe,
      'packages/server/src/sources/link.pipe.ts': pipe,
      'packages/server/src/sources/pipes/extra.pipe.ts': `
        import type { PipeTransform } from '@nestjs/common';
        export const limit = 3;
        export class Extra implements PipeTransform { transform(input: unknown) { return input; } }
      `,
      'packages/server/src/sources/pipes/injected.pipe.ts': `
        import { Injectable } from '@nestjs/common';
        import type { PipeTransform } from '@nestjs/common';
        @Injectable()
        export class InjectedPipe implements PipeTransform { transform(input: unknown) { return input; } }
      `,
      'packages/server/src/sources/support/stray.ts': `
        import type { PipeTransform } from '@nestjs/common';
        export class StrayPipe implements PipeTransform { transform(input: unknown) { return input; } }
      `,
      'packages/server/src/sources/sources.controller.ts': `
        import { Contract } from '#core/rpc/contract.decorator';
        import { Input, Signal } from '#core/rpc/input.decorator';
        import { RequestUrl } from '#core/http/request-url.decorator';
        import { LinkInputPipe } from './pipes/link-input.pipe.ts';
        import { StrayPipe } from './support/stray.ts';
        const shared = new LinkInputPipe();
        @Contract({})
        export class SourcesController {
          constructor(private readonly sources: unknown) {}
          addLink(@Input(new LinkInputPipe()) input: unknown) { return input; }
          install(@Input() input: unknown, @Signal() signal?: AbortSignal) { return [input, signal]; }
          bare(input: unknown) { return input; }
          shared(@Input(shared) input: unknown) { return input; }
          stray(@Input(new StrayPipe()) input: unknown) { return input; }
          extra(@Input() input: unknown, @Signal() signal: AbortSignal, more: unknown) {
            return [input, signal, more];
          }
          swapped(@Input() input: unknown, @Input() signal: unknown) { return [input, signal]; }
          static helper(value: unknown) { return value; }
        }
        export class CallbackController {
          callback(@RequestUrl({ pipes: [new StrayPipe(), new LinkInputPipe()] }) url: URL) {
            return url;
          }
        }
      `,
      'packages/server/src/sources/dto/add-link.dto.ts': `
        import { z } from 'zod';
        export const addLinkInputSchema = z.object({ url: z.string() });
        export const linkPreviewSchema = z.object({ url: z.string() });
      `,
      'packages/server/src/sources/sources.service.ts': `
        import { addLinkInputSchema, linkPreviewSchema } from './dto/add-link.dto.ts';
        export class SourcesService {
          addLink(input: unknown) { return addLinkInputSchema.parse(input); }
          check({ url }: { url: string }) { return addLinkInputSchema.safeParse(url).success; }
          preview(value: unknown) { return linkPreviewSchema.parse(value); }
          fresh() { return addLinkInputSchema.parse({ url: 'https://example.com' }); }
        }
      `,
      'packages/server/src/sources/sources.service.spec.ts': `
        import { addLinkInputSchema } from './dto/add-link.dto.ts';
        export const fixture = (input: unknown) => addLinkInputSchema.parse(input);
      `
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => {
        const path = filename.split('/packages/server/src/')[1];

        return `${path}: ${message.split(/[.,:]/)[0]}`;
      })
      .sort()
  ).toEqual([
    'sources/link.pipe.ts: Pipes live in <feature>/pipes/<name>',
    'sources/pipes/extra.pipe.ts: This pipe module exports exactly one class',
    'sources/pipes/extra.pipe.ts: This pipe module exports exactly one class',
    'sources/pipes/injected.pipe.ts: Pipes are created with `new` and never resolved by Nest',
    'sources/sources.controller.ts: A contract handler takes `@Input(',
    'sources/sources.controller.ts: A contract handler takes `@Input(',
    'sources/sources.controller.ts: A contract handler takes `@Input(',
    'sources/sources.controller.ts: Pass a pipe as `new XPipe()` imported from a pipes/<name>',
    'sources/sources.controller.ts: Pass a pipe as `new XPipe()` imported from a pipes/<name>',
    'sources/sources.controller.ts: Pass a pipe as `new XPipe()` imported from a pipes/<name>',
    'sources/sources.service.ts: The contract already parsed this input',
    'sources/sources.service.ts: The contract already parsed this input',
    'sources/support/stray.ts: Pipes live in <feature>/pipes/<name>'
  ]);
});

test('repository lint enables the rule for server sources', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintFiles(
    { assert },
    {
      'packages/server/src/generated-feature/generated-feature.controller.ts': `
        import { Contract } from '#core/rpc/contract.decorator';
        @Contract({})
        export class GeneratedFeatureController {
          list(input: unknown) { return input; }
        }
      `
    },
    undefined,
    true
  );

  expect(
    diagnostics
      .filter(({ code }) => code === 'study(input-pipes)')
      .map(({ filename }) => filename.split('/packages/server/src/')[1])
  ).toEqual(['generated-feature/generated-feature.controller.ts']);
});

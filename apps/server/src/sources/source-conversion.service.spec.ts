import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Language } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { AI_CREDENTIALS, AI_PREFERENCES } from '../core/ai/ai.tokens.ts';
import { TextConversionAgent } from './agents/text-conversion.agent.ts';
import { SourceConversionService } from './source-conversion.service.ts';
import type { ConversionContext } from './source-conversion.service.types.ts';

describe('SourceConversionService', () => {
  let module: TestingModule;
  let conversion: SourceConversionService;
  let refreshToken: string | null;

  beforeEach(async () => {
    refreshToken = null;
    module = await Test.createTestingModule({
      providers: [
        SourceConversionService,
        { provide: AI_PREFERENCES, useValue: { language: () => Language.ITALIAN } },
        { provide: AI_CREDENTIALS, useValue: { account: () => ({ refreshToken }) } }
      ]
    }).compile();
    conversion = module.get(SourceConversionService);
  });

  afterEach(async () => {
    await module.close();
  });

  test('localizes the available strategy and protects its list from caller mutation', async () => {
    const [strategy] = await conversion.conversionStrategies();

    expect(strategy).toMatchObject({
      id: 'chatgpt',
      name: 'Conversione testo con IA',
      supportedInputs: ['text', 'pdf']
    });

    strategy.supportedInputs.pop();
    expect(conversion.conversionStrategyForInput('chatgpt', 'pdf').id).toBe('chatgpt');
  });

  test('keeps offline decoding supported and session-backed vision unverified', async () => {
    await expect(
      conversion.importCapability({ kind: 'text', mime: 'text/plain' })
    ).resolves.toStrictEqual({
      kind: 'text',
      recognized: true,
      status: 'supported',
      path: 'text',
      reason: 'local_decoder',
      provider: { authentication: 'signed_out', capability: 'unverified' }
    });

    refreshToken = 'session-fixture';
    await expect(
      conversion.importCapability({ kind: 'image', mime: 'image/png' })
    ).resolves.toStrictEqual({
      kind: 'image',
      recognized: true,
      status: 'unavailable',
      path: 'vision',
      reason: 'provider_unverified',
      provider: { authentication: 'session_configured', capability: 'unverified' }
    });

    await expect(
      conversion.importCapability({ kind: 'other', mime: 'application/octet-stream' })
    ).resolves.toMatchObject({
      recognized: false,
      status: 'unavailable',
      path: 'none',
      reason: 'no_decoder'
    });
  });

  function markdownResponse(markdown: string): ConversionContext {
    return {
      generate: (agent, input) => {
        expect(agent).toBe(TextConversionAgent);
        expect(input).toStrictEqual({ text: 'Original text' });

        return Promise.resolve(markdown as never);
      }
    };
  }

  test('decodes repaired Markdown to an anchored document', async () => {
    const result = await conversion.convertDocument(
      'chatgpt',
      { kind: 'text', text: 'Original text' },
      markdownResponse('# Heading\n\nRepaired text')
    );

    expect(result.blocks).toMatchObject([
      { kind: 'heading', text: 'Heading', anchor: { type: 'text' } },
      { kind: 'paragraph', text: 'Repaired text', anchor: { type: 'text' } }
    ]);
  });

  test.each([3, 100_001])('rejects unusable converted text of length %i', async (length) => {
    const markdown = length === 3 ? ' '.repeat(length) : 'x'.repeat(length);

    await expect(
      conversion.convertDocument(
        'chatgpt',
        { kind: 'text', text: 'Original text' },
        markdownResponse(markdown)
      )
    ).rejects.toMatchObject({ kind: 'invalid_input' });
  });

  test('rejects unsupported strategies, malformed PDFs and empty input before invoking a model', async () => {
    const context: ConversionContext = {
      generate: () => {
        throw new Error('unexpected model invocation');
      }
    };

    await expect(
      conversion.convertDocument('unknown', { kind: 'text', text: 'Original text' }, context)
    ).rejects.toMatchObject({ kind: 'unsupported' });
    await expect(
      conversion.convertDocument('chatgpt', { kind: 'text', text: '' }, context)
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(
      conversion.convertDocument('chatgpt', { kind: 'pdf', bytes: Uint8Array.of(1, 2, 3) }, context)
    ).rejects.toMatchObject({ kind: 'invalid_input', message: 'Cannot read PDF' });
  });
});

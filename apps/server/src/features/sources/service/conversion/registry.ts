/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Defines typed conversion strategies and validates their canonical document         │
 * │ outputs.                                                                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Discovers registered conversion methods and dispatches typed inputs.                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Callers own workflow activities, model execution and all persistent publication.         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { StudyError } from '@study/contracts';
import { conversionStrategyIdSchema, textConversionInputSchema } from '@study/contracts';
import type { Document } from '@study/contracts';
import { documentSchema } from '@study/contracts';
import { text } from '@study/localization';
import type { Locale, StaticMessageKey } from '@study/localization';
import { fromAsync } from '@study/server';
import type { AgentDefinition } from '@study/server';
import { Schema } from 'effect';

import { checkInput, DEFAULT_MAX_BYTES } from '#server/features/sources/decoders/common';

export type ConversionInput = { kind: 'text'; text: string } | { kind: 'pdf'; bytes: Uint8Array };

export interface ConversionContext {
  readonly generate: <
    I extends Schema.ConstraintDecoder<unknown>,
    O extends Schema.ConstraintDecoder<unknown>
  >(
    definition: AgentDefinition<I, O> & { context?: undefined },
    input: I['Type']
  ) => Promise<O['Type']>;
}

export interface ConversionStrategy {
  readonly id: string;
  readonly label: StaticMessageKey;
  readonly supportedInputs: readonly ConversionInput['kind'][];
  readonly convert: (
    input: ConversionInput,
    context: ConversionContext
  ) => Promise<Document>;
}

/** Validates registrations and dispatches bounded inputs to canonical Document converters. */
export function makeConversionRegistry(strategies: readonly ConversionStrategy[]) {
  const entries = new Map(strategies.map((strategy) => [strategy.id, strategy]));

  if (
    entries.size !== strategies.length ||
    strategies.some((strategy) => !Schema.is(conversionStrategyIdSchema)(strategy.id))
  )
    throw new RangeError('Invalid or duplicate conversion strategy');

  /** Missing methods fail explicitly so provider changes remain intentional. */
  function requireStrategy(id: string) {
    const strategy = entries.get(id);

    if (!strategy) throw new StudyError('unsupported', 'Conversion strategy is unavailable');

    return strategy;
  }

  /** Returns isolated capability data without exposing strategy execution. */
  function describe(id: string) {
    const strategy = requireStrategy(id);

    return {
      id: strategy.id,
      label: strategy.label,
      supportedInputs: [...strategy.supportedInputs]
    };
  }

  return {
    describe,
    forInput: (preferredId: string, kind: ConversionInput['kind']) => {
      // Unknown methods are explicit failures; never silently switch a document's provider.
      const preferred = requireStrategy(preferredId);

      if (preferred.supportedInputs.includes(kind)) return describe(preferred.id);

      const fallback = strategies.find((strategy) => strategy.supportedInputs.includes(kind));

      if (!fallback)
        throw new StudyError('unsupported', 'No conversion strategy supports this input');

      return describe(fallback.id);
    },
    list: (locale: Locale) =>
      strategies.map((strategy) => ({
        id: strategy.id,
        name: text(locale, strategy.label),
        supportedInputs: [...strategy.supportedInputs]
      })),
    convert: (id: string, input: ConversionInput, context: ConversionContext) =>
      fromAsync(async () => {
        let strategy: ConversionStrategy;

        try {
          strategy = requireStrategy(id);
        } catch (error) {
          throw error instanceof StudyError
            ? error
            : new StudyError('internal', 'Invalid conversion strategy', { cause: error });
        }

        if (!strategy.supportedInputs.includes(input.kind))
          throw new StudyError('unsupported', 'Conversion input is unsupported');

        try {
          if (input.kind === 'pdf') checkInput(input.bytes, DEFAULT_MAX_BYTES);
          else Schema.decodeUnknownSync(textConversionInputSchema)(input);
        } catch (cause) {
          throw cause instanceof StudyError
            ? cause
            : new StudyError('invalid_input', 'Invalid conversion input', { cause });
        }

        const result = await strategy.convert(input, context);

        try {
          const document = Schema.decodeUnknownSync(documentSchema)(result);

          if (
            !document.blocks.some((block) => block.text.trim()) ||
            (input.kind === 'text' &&
              document.blocks.reduce((size, block) => size + block.text.length, 0) > 100_000)
          )
            throw new StudyError('invalid_input', 'Conversion returned empty or oversized text');

          return document;
        } catch (cause) {
          throw cause instanceof StudyError
            ? cause
            : new StudyError('invalid_input', 'Invalid conversion output', { cause });
        }
      })
  };
}

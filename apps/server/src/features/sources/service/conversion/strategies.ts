/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Registers the available conversion implementations in one canonical location.      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Connects concrete conversion implementations to shared discovery and dispatch.         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Feature services expose capabilities while workflow activities own execution.            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { Effect } from 'effect';

import { language } from '#server/features/settings/index';

import { chatGptConversion } from './chatgpt.ts';
import { makeConversionRegistry } from './registry.ts';

const conversions = makeConversionRegistry([chatGptConversion]);

export const {
  describe: conversionStrategy,
  forInput: conversionStrategyForInput,
  convert: convertDocument
} = conversions;

export function conversionStrategies() {
  return Effect.map(language(), conversions.list);
}

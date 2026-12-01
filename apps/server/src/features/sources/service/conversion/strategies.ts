/** @file Registers the available conversion implementations in one canonical location. */

import { chatGptConversion } from './chatgpt.ts';
import { makeConversionRegistry } from './registry.ts';

export const conversions = makeConversionRegistry([chatGptConversion]);

/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Limits decoder paths to the decoders a Web Worker bundles.                         │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `capability.decoder.ts`, reporting no decoder for HTML and Office        │
 * │   content, so ingestion fails as unsupported and import capability reads unavailable.    │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The HTML, Office and spreadsheet decoders parse markup with cheerio, which the worker    │
 * │ build links to a value that throws. The original file is still stored.                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { decoderPath } from '../decoders/capability.decoder.ts';

type DecoderPath = ReturnType<typeof decoderPath>;

const unbundled = new Set<DecoderPath>(['html', 'office']);

export function bundledDecoderPath(path: DecoderPath): DecoderPath {
  return unbundled.has(path) ? 'none' : path;
}

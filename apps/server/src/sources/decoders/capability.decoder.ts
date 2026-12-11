/** @file Routes recognized source content to supported ingestion decoder paths. */

import { detectedMime, sniff, viewerExtension } from '../support/sniff.shared.ts';
import type { Detected, SourceKind } from '../support/sniff.shared.ts';

/** Classifies fetched link content before choosing its decoder. */
export function fetchedPageKind(name: string, bytes: Uint8Array, mime: string): Detected {
  const detected = sniff(name, bytes);

  if (mime === 'text/html' && ['text', 'code', 'other'].includes(detected.kind))
    return { kind: 'web', mime: 'text/html' };

  const declared = detectedMime(mime);

  return detected.kind !== 'other' && (detected.kind !== 'text' || declared.kind === 'other')
    ? detected
    : declared;
}

export function decoderPath(input: { kind: SourceKind; mime: string }) {
  if (
    input.kind === 'web' ||
    (input.mime === 'text/html' && ['text', 'code', 'note'].includes(input.kind))
  )
    return 'html';

  if (
    ['text', 'code', 'note'].includes(input.kind) ||
    (input.kind === 'spreadsheet' && input.mime.startsWith('text/'))
  )
    return 'text';

  if (officePath(input)) return 'office';

  if (visionPath(input)) return 'vision';

  return 'none';
}

function officePath(input: { kind: SourceKind; mime: string }) {
  const format = viewerExtension(input.kind, input.mime);

  return format === 'docx' || format === 'pptx' || format === 'xlsx';
}

function visionPath(input: { kind: SourceKind; mime: string }) {
  return (
    (input.kind === 'pdf' && input.mime === 'application/pdf') ||
    (input.kind === 'image' &&
      ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(input.mime))
  );
}

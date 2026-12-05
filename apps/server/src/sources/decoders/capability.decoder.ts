/** @file Routes recognized source content to supported ingestion decoder paths. */

import { viewerExtension } from '../support/sniff.shared.ts';
import type { SourceKind } from '../support/sniff.shared.ts';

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

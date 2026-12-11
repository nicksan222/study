import { expect, test } from 'vite-plus/test';

import { sniff, viewerExtension } from './sniff.shared.ts';

test('detects signatures and preserves office formats stored in zip containers', () => {
  expect(
    sniff('photo.bin', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ).toStrictEqual({ kind: 'image', mime: 'image/png' });
  expect(sniff('report.docx', Uint8Array.from([0x50, 0x4b, 0x03, 0x04])).kind).toBe('document');
  expect(viewerExtension('image', 'image/svg+xml')).toBeNull();
});

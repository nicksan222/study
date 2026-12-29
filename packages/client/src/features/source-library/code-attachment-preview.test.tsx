import { catalogs } from '@study/localization';
import { sourceSchema } from '@study/server/api';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { importedSource } from '../material-library/test/support';
import { SourceAttachmentView } from './source-attachment-view';

const copy = catalogs.english;

function open(bytes: Uint8Array<ArrayBuffer>, sizeBytes = BigInt(bytes.length)) {
  const source = sourceSchema.parse({
    ...importedSource,
    name: 'assay.py',
    kind: 'code',
    mime: 'text/plain',
    uri: null,
    sizeBytes
  });
  const harness = rpcHandlersTransport({
    'sources.sourceExport': async () => ({ source, bytes })
  });

  render(
    <harness.wrapper>
      <SourceAttachmentView source={source} pinned={false} inMaterials>
        <p>Extracted text</p>
      </SourceAttachmentView>
    </harness.wrapper>
  );
}

test('shows a code file as written, copies it exactly and wraps on request', async ({ expect }) => {
  const user = userEvent.setup();
  const code = 'def mean(values):\r\n    return sum(values) / len(values)\r\n';

  open(Uint8Array.from(new TextEncoder().encode(code)));

  const file = await screen.findByRole('figure', { name: 'assay.py' });
  const text = file.querySelector('pre');

  expect(file).toHaveTextContent('2 lines · 57 B');
  expect(text).toHaveTextContent(code.replaceAll('\r\n', '\n'), { normalizeWhitespace: false });
  expect(text).toHaveAttribute('data-wrap', 'false');

  await user.click(screen.getByRole('button', { name: copy.MaterialWrapLines, pressed: false }));
  expect(text).toHaveAttribute('data-wrap', 'true');

  await user.click(screen.getByRole('button', { name: copy.CopyText }));
  expect(await navigator.clipboard.readText()).toBe(code);
});

test.each([
  ['is not UTF-8', new Uint8Array([0xff, 0xfe, 0x41]), undefined],
  ['is blank', new Uint8Array([0x0a]), undefined],
  ['is too large to lay out', new Uint8Array([0x41]), 2n * 1024n * 1024n]
])('keeps the extracted text when the file %s', async (_, bytes, size) => {
  open(bytes, size);

  await screen.findByText('Extracted text');
});

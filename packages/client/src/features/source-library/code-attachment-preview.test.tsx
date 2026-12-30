import { catalogs } from '@study/localization';
import { sourceSchema } from '@study/server/api';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { importedSource } from '../material-library/test/support';
import { SourceAttachmentView } from './source-attachment-view';

const copy = catalogs.english;

type File = { name: string; kind: 'code' | 'text'; mime: string };

const python: File = { name: 'assay.py', kind: 'code', mime: 'text/plain' };

const markdown: File = { name: 'notes.md', kind: 'text', mime: 'text/markdown' };

const plain: File = { name: 'notes.txt', kind: 'text', mime: 'text/plain' };

function open(
  bytes: Uint8Array<ArrayBuffer>,
  { file = python, sizeBytes = BigInt(bytes.length) }: { file?: File; sizeBytes?: bigint } = {}
) {
  const source = sourceSchema.parse({
    ...importedSource,
    ...file,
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

test.for([markdown, plain])(
  'shows $name as written, with its prose wrapped',
  async (file, { expect }) => {
    const text = '# Mitosis\n\n- **Prophase** comes first.\n';

    open(Uint8Array.from(new TextEncoder().encode(text)), { file });

    const pre = (await screen.findByRole('figure', { name: file.name })).querySelector('pre');

    expect(pre).toHaveTextContent(text, { normalizeWhitespace: false });
    expect(pre).toHaveAttribute('data-wrap', 'true');
    expect(screen.queryByRole('heading')).toBeNull();
  }
);

test.each([
  ['code file is not UTF-8', python, new Uint8Array([0xff, 0xfe, 0x41]), undefined],
  ['text file is not UTF-8', plain, new Uint8Array([0xff, 0xfe, 0x41]), undefined],
  ['file is blank', python, new Uint8Array([0x0a]), undefined],
  ['file is too large to lay out', markdown, new Uint8Array([0x41]), 2n * 1024n * 1024n]
])('keeps the extracted text when the %s', async (_, file, bytes, sizeBytes) => {
  open(bytes, { file, sizeBytes });

  await screen.findByText('Extracted text');
});

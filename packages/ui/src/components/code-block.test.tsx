import { render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, test } from 'vite-plus/test';

import { CodeBlock, CodeBlockContent, CodeBlockHeader, CodeBlockTitle } from './code-block';
import { codeLanguage } from './code-language';

function Block({ label, ...content }: { label: string } & ComponentProps<typeof CodeBlockContent>) {
  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>{label}</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent {...content} />
    </CodeBlock>
  );
}

test('colours code in both palettes and keeps its text exact', async () => {
  const code = "const name = 'Physics';\n\n// Done\nreturn name;";

  render(<Block label="Code" value={code} language="javascript" />);

  const keyword = await screen.findByText('const');
  const text = screen.getByText(/Physics/u);

  for (const palette of ['--shiki-light', '--shiki-dark']) {
    const colour = keyword.style.getPropertyValue(palette);

    expect(colour).toMatch(/^#/u);
    expect(text.style.getPropertyValue(palette)).not.toBe(colour);
  }

  expect(screen.getByRole('figure', { name: 'Code' }).querySelector('pre')).toHaveTextContent(
    `${code}\n`,
    { normalizeWhitespace: false }
  );
});

test('colours a JSON result that was cut before its end', async () => {
  render(<Block label="Result" value={'{"name": "Phy'} language="json" />);

  await waitFor(() =>
    expect(screen.getByText(/name/u).style.getPropertyValue('--shiki-light')).toMatch(/^#/u)
  );
});

test('leaves printed output without a language plain', () => {
  render(<Block label="Printed output" value="return 1" />);

  expect(screen.getByText('return 1').tagName).toBe('PRE');
});

test('numbers the lines of a file as an editor does, whatever its line endings', () => {
  render(<Block label="notes.unknown" value={'first\r\n\r\nthird\r\n'} lineNumbers />);

  const lines = [...screen.getByRole('figure').querySelectorAll<HTMLElement>('[data-line]')];

  expect(lines.map((line) => [line.dataset.line, line.textContent])).toEqual([
    ['1', 'first\n'],
    ['2', '\n'],
    ['3', 'third\n']
  ]);
});

test('leaves a file too long to colour numbered and plain', () => {
  const row = 'const reading = 1;';

  render(<Block label="Readings" value={`${row}\n`.repeat(6000)} language="javascript" />);

  const lines = screen.getByRole('figure').querySelectorAll('[data-line]');

  expect(lines).toHaveLength(6000);
  expect(lines[5999]?.childElementCount).toBe(0);
});

test.each([
  ['Assay.PY', 'python'],
  ['cell.test.tsx', 'tsx'],
  ['notebook.ipynb', 'json'],
  ['README', undefined],
  ['py', undefined]
])('reads the language of %s from its extension', (name, language) => {
  expect(codeLanguage(name)).toBe(language);
});

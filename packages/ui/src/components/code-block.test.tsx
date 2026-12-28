import { render, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vite-plus/test';

import { CodeBlock } from './code-block';

const copy = { copyLabel: 'Copy', copiedLabel: 'Copied' };

test('colours code in both palettes and keeps its text exact', async () => {
  const code = "const name = 'Physics';\n\n// Done\nreturn name;";

  render(<CodeBlock label="Code" value={code} language="javascript" {...copy} />);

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
  render(<CodeBlock label="Result" value={'{"name": "Phy'} language="json" {...copy} />);

  await waitFor(() =>
    expect(screen.getByText(/name/u).style.getPropertyValue('--shiki-light')).toMatch(/^#/u)
  );
});

test('leaves printed output without a language plain', () => {
  render(<CodeBlock label="Printed output" value="return 1" {...copy} />);

  expect(screen.getByText('return 1').tagName).toBe('PRE');
});

import { expect, it } from 'vite-plus/test';

import { compact, counted, percentage } from './numbers.ts';

it('writes numbers the way the language of the short does', () => {
  expect(compact(8_200_000, 'english')).toBe('8.2M');
  expect(compact(8_200_000, 'italian')).toMatch(/^8,2\sMln$/);
  expect(compact(0.25, 'italian')).toBe('0,25');
  expect(compact(1234, 'english')).toBe('1.2K');
  expect(percentage(99.75, 'english')).toBe('99.75%');
  expect(percentage(0.4, 'italian')).toBe('0,4%');
});

it.each([
  ['8.2 billion', 0.5, '4.1 billion'],
  ['8,2 miliardi', 0.5, '4,1 miliardi'],
  ['0,5%', 0.5, '0,2%'],
  ['1,500 km', 0.5, '750 km'],
  ['1,500 km', 0.8, '1,200 km'],
  ['1.500.000', 0.5, '750.000'],
  ['1,234.56', 0.5, '617.28'],
  ['1.234,567', 0.5, '617,283'],
  ['0.125', 0.5, '0.062'],
  ['1 in 5', 0.4, '0 in 5'],
  ['100', 0, '0'],
  ['1969.', 0.5, '984.'],
  ['H2O', 1, 'H2O'],
  ['None', 0.5, 'None']
])('counts up to %s in its own notation', (text, progress, shown) => {
  expect(counted(text, progress)).toBe(shown);
  expect(counted(text, 1)).toBe(text);
});

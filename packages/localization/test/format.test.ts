import { test } from '@study/testing';

import { catalogs } from '../src/catalog.ts';
import {
  age,
  anchorLabel,
  countText,
  duration,
  elapsed,
  joined,
  mediaSize,
  moment,
  secondsTaken,
  sourceCount,
  text
} from '../src/index.ts';

test.unit.stable('catalog and formatting match the Rust examples', ({ assert: assertions }) => {
  const assert: test.Assert = assertions;

  assert.strictEqual(text('italian', 'Home'), 'Panoramica');
  assert.strictEqual(joined(['Question 1', '', 'PDF']), 'Question 1 · PDF');
  assert.strictEqual(mediaSize('english', 1048524), '1023.9 KiB');
  assert.strictEqual(mediaSize('english', 1048525), '1.0 MiB');
  assert.strictEqual(secondsTaken('italian', 4.2), '4,2 s');
});

test.unit.stable('counts, dates and anchors', ({ assert: assertions }) => {
  const assert: test.Assert = assertions;

  assert.strictEqual(sourceCount('italian', 2), '2 fonti');
  assert.strictEqual(age('english', 604800), '1w');
  assert.strictEqual(elapsed('english', 30), 'just now');
  assert.strictEqual(elapsed('english', 4 * 60 + 59), '4 minutes ago');
  assert.strictEqual(elapsed('english', 3600), '1 hour ago');
  assert.strictEqual(elapsed('italian', 86400), 'ieri');
  assert.strictEqual(duration('english', 12), '12 seconds');
  assert.strictEqual(duration('italian', 180), '3 minuti');
  const today = { year: 2026, month: 3, day: 1 },
    yesterday = { year: 2026, month: 2, day: 28 };

  assert.strictEqual(moment('english', today, yesterday, [23, 59]), 'Yesterday 23:59');
  assert.strictEqual(
    anchorLabel('english', { kind: 'time', startMs: 245000, endMs: 280400 }),
    '4:05–4:40'
  );
});

test.unit.stable('localized plurals cover zero, one and many in both locales', ({ expect }) => {
  for (const [locale, expected] of [
    ['english', ['0 sources', '1 source', '3 sources']],
    ['italian', ['0 fonti', '1 fonte', '3 fonti']]
  ] as const) {
    expect([0, 1, 3].map((count) => countText(locale, 'source', count))).toStrictEqual(expected);
  }
});
test.unit.stable(
  'English and Italian catalogs have exactly the same message keys',
  ({ expect }) => {
    expect(Object.keys(catalogs.italian).sort()).toStrictEqual(
      Object.keys(catalogs.english).sort()
    );
  }
);

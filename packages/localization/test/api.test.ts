import { catalogs, createLocalization, text } from '@study/localization';
import { assert, test } from 'vite-plus/test';

test('translations require parameters and replace them literally', () => {
  const l = createLocalization('italian');

  assert.strictEqual(l.t('Home'), 'Panoramica');
  assert.strictEqual(
    l.t('VoiceDownloadSize', { size: '$& {count} <1 MB>' }),
    'Dimensione del download: $& {count} <1 MB>'
  );
  assert.strictEqual(text('english', 'PracticeDueCards', { count: 3 }), '3 due');
});

test('localizations are immutable, isolated, and safe to destructure', () => {
  const english = createLocalization('english');
  const italian = createLocalization('italian');
  const { t, count, number, date } = italian;

  assert.ok(Object.isFrozen(english));
  assert.strictEqual(english.locale, 'english');
  assert.strictEqual(italian.locale, 'italian');
  assert.strictEqual(t('Home'), 'Panoramica');
  assert.strictEqual(english.t('Home'), 'Overview');
  assert.strictEqual(count('source', 2), '2 fonti');
  assert.strictEqual(number(1234n), new Intl.NumberFormat('it-IT').format(1234n));
  assert.strictEqual(number(0.5, { style: 'percent' }), '50%');
  assert.strictEqual(
    date(0n, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }),
    new Intl.DateTimeFormat('it-IT', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC'
    }).format(0)
  );
});

test('date options accept individual Intl fields', () => {
  const l = createLocalization('english');

  assert.strictEqual(l.date(0, { year: 'numeric', timeZone: 'UTC' }), '1970');
});

test('catalog exports cannot mutate existing or future translators', () => {
  assert.ok(Object.isFrozen(catalogs));
  assert.ok(Object.isFrozen(catalogs.english));
  assert.ok(Object.isFrozen(catalogs.italian));
});

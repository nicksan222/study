import { createLocalization } from '@study/localization';
import { test } from '@study/testing';

import { unsavedSettingDetail } from './unsaved-setting';

test.unit.stable('names the setting and the value it still holds', ({ expect }) => {
  const english = createLocalization('english');
  const italian = createLocalization('italian');

  expect(
    unsavedSettingDetail(english, 'Autosave interval', { kind: 'count', unit: 'second', value: 3 })
  ).toBe(
    'Autosave interval is still 3 seconds. Check the connection to the Study server and try again.'
  );
  expect(
    unsavedSettingDetail(italian, 'Intervallo di salvataggio', {
      kind: 'count',
      unit: 'second',
      value: 1
    })
  ).toBe(
    'Intervallo di salvataggio: il valore salvato è ancora 1 secondo. Controlla la connessione al server di Study e riprova.'
  );
  expect(unsavedSettingDetail(english, 'Spell check', { kind: 'switch', value: false })).toBe(
    'Spell check is still off. Check the connection to the Study server and try again.'
  );
  expect(
    unsavedSettingDetail(italian, 'Dimensione', { kind: 'count', unit: 'pixel', value: 16 })
  ).toContain('ancora 16 pixel.');
  expect(unsavedSettingDetail(english, 'Layout', { kind: 'unknown' })).toBe(
    'Layout kept its saved value. Check the connection to the Study server and try again.'
  );
});

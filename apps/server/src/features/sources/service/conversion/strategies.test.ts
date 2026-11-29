/** @file Verifies that the conversion catalog follows the persisted app language. */

import { Language } from '@study/contracts';
import { test } from '@study/testing';

test.server.stable(
  'conversion strategies use the current language without rebuilding the service',
  async ({ rpc: { call }, expect }) => {
    const preferences = await call('settings.appSettings', {});

    expect(await call('sources.conversionStrategies', {})).toContainEqual({
      id: 'chatgpt',
      name: 'AI text conversion',
      supportedInputs: ['text', 'pdf']
    });
    await call('settings.saveAppSettings', { ...preferences, language: Language.ITALIAN });
    expect(await call('sources.conversionStrategies', {})).toContainEqual({
      id: 'chatgpt',
      name: 'Conversione testo con IA',
      supportedInputs: ['text', 'pdf']
    });
  }
);

import { expect, test } from 'vite-plus/test';

import { parakeetStrategy } from './parakeet.strategy.ts';
import {
  selectSpeechRecognitionStrategy,
  speechModelDirectory
} from './speech-recognition.strategy.ts';

test('keeps installed Parakeet models at the existing root and isolates other strategies', () => {
  const selected = selectSpeechRecognitionStrategy();

  expect(selected).toBe(parakeetStrategy);
  expect(speechModelDirectory(selected)).toBe('');
  expect(
    speechModelDirectory({ ...selected, model: { ...selected.model, id: 'alternate-decoder' } })
  ).toBe('models/model-alternate-decoder');
});

test('rejects a request for a model absent from the registry', () => {
  expect(() => selectSpeechRecognitionStrategy('unregistered-decoder')).toThrow(
    expect.objectContaining({ kind: 'invalid_input', message: 'Speech model is not registered' })
  );
});

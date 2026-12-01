/** @file Defines Google Gemini defaults and API key model construction for the shared provider registry. */

import { defineApiKeyProvider } from './definition.ts';
import { createGoogleModel } from './google-model.ts';

export const google = defineApiKeyProvider({
  id: 'google',
  name: 'Google Gemini',
  createModel: createGoogleModel
});

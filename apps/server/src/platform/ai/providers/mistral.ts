/** @file Defines Mistral AI identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const mistral = compatibleProvider({
  id: 'mistral',
  name: 'Mistral AI',
  baseURL: 'https://api.mistral.ai/v1'
});

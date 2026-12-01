/** @file Defines Cerebras identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const cerebras = compatibleProvider({
  id: 'cerebras',
  name: 'Cerebras',
  baseURL: 'https://api.cerebras.ai/v1'
});

/** @file Defines OpenRouter identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const openrouter = compatibleProvider({
  id: 'openrouter',
  name: 'OpenRouter',
  baseURL: 'https://openrouter.ai/api/v1'
});

/** @file Defines xAI identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const xai = compatibleProvider({
  id: 'xai',
  name: 'xAI',
  baseURL: 'https://api.x.ai/v1'
});

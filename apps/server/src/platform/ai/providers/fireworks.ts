/** @file Defines Fireworks AI identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const fireworks = compatibleProvider({
  id: 'fireworks',
  catalogId: 'fireworks-ai',
  name: 'Fireworks AI',
  baseURL: 'https://api.fireworks.ai/inference/v1'
});

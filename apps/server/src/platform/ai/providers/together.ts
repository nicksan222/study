/** @file Defines Together AI identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const together = compatibleProvider({
  id: 'together',
  catalogId: 'togetherai',
  name: 'Together AI',
  baseURL: 'https://api.together.xyz/v1'
});

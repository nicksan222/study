/** @file Defines DeepSeek identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const deepseek = compatibleProvider({
  id: 'deepseek',
  name: 'DeepSeek',
  baseURL: 'https://api.deepseek.com'
});

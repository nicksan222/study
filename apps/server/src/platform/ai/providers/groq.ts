/** @file Defines Groq identity and API key model construction for the shared provider registry. */

import { compatibleProvider } from './compatible.ts';

export const groq = compatibleProvider({
  id: 'groq',
  name: 'Groq',
  baseURL: 'https://api.groq.com/openai/v1'
});

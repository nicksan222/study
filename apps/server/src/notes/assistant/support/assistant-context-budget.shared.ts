/** Study's bounded prompt budget; token counts are estimates at four characters per token. */
export const assistantContextBudget = {
  characters: 200000,
  reserve: 80000,
  compactAt: 100000,
  keepRecent: 48000,
  summary: 16000
} as const;

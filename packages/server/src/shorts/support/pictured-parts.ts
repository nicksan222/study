import type { AgentPart } from '#core/ai';

import type { PicturedPrompt } from './pictured-prompt.ts';

/** Puts each picture after its number, so a writer can refer to what it sees. */
export function picturedParts({ prompt, pictures }: PicturedPrompt): readonly AgentPart[] {
  return [
    { type: 'text', text: prompt },
    ...pictures.flatMap(({ number, data, mediaType }): AgentPart[] => [
      { type: 'text', text: `Picture ${number}:` },
      { type: 'file', data, mediaType }
    ])
  ];
}

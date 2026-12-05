import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { VisionTranscriptionAgent } from './vision-transcription.agent.ts';

test('uses a binary image part and rejects malformed or unrelated attachments', async () => {
  const module = await Test.createTestingModule({
    providers: [VisionTranscriptionAgent]
  }).compile();

  try {
    const agent = module.get(VisionTranscriptionAgent);
    const image = {
      prompt: 'Transcribe all 1 page(s) in order.',
      data: 'iVBORw==',
      mediaType: 'image/png'
    };

    expect(agent.prompt(agent.input.parse(image))).toStrictEqual([
      { type: 'text', text: image.prompt },
      { type: 'file', data: image.data, mediaType: image.mediaType }
    ]);
    expect(agent.input.safeParse({ ...image, data: '!*' }).success).toBe(false);
    expect(agent.input.safeParse({ ...image, mediaType: 'text/html' }).success).toBe(false);
  } finally {
    await module.close();
  }
});

import { z } from 'zod';

import { releaseDate } from '../model-listing.ts';
import type { ListedModel } from '../model-strategy.types.ts';
import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';

const togetherModel = compatibleModel.extend({
  type: z.string().optional(),
  display_name: z.string().optional(),
  pricing: z.object({ input: z.number(), output: z.number() }).optional().catch(undefined)
});

export class TogetherStrategy extends OpenAiCompatibleStrategy<z.infer<typeof togetherModel>> {
  protected readonly name = 'together';
  protected readonly baseURL = 'https://api.together.xyz/v1';
  protected readonly entry = togetherModel;

  protected override describe({
    id,
    type,
    display_name: name,
    created,
    pricing: price
  }: z.infer<typeof togetherModel>): ListedModel | undefined {
    return type !== undefined && type !== 'chat'
      ? undefined
      : { id, name, released: releaseDate(created), price };
  }
}
